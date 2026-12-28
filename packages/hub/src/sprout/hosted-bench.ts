/**
 * A test's hub with a person's machine beside it (ORC-0077): the hub's own
 * routes, the reference host in place of a runner, and a line between them
 * that carries the contract's frames the way a machine's listener does. With
 * `shared`, the hub also runs new conversations on the shared host, whose
 * line the runtime's own agent holds, as Graft does.
 */
import { expect } from 'bun:test';
import type { Meter } from '@opentelemetry/api';
import { parseCommand, ReferenceHost, type Command, type Fetch, type ReferenceOptions, type Wire } from '@vantage/host';
import { gitConnector, type Connector } from '@vantage/connectors';
import { createLive } from '../live.ts';
import { putSecret } from '../secrets.ts';
import { world, type TestApp } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { SPROUT_API, type ConversationEvent, type ConversationSummary } from './contract.ts';
import { hostedChats } from './chats.ts';
import { commandsUnsent } from './hosted.ts';
import { sharedLine, type HostKey, type Line } from './hosts.ts';
import { CONVERSATION_CHANNEL_PREFIX, eventsAfter, SPROUT_PERSON_PREFIX } from './store.ts';
import { until } from './testing.ts';

export const ANA = { 'x-forwarded-user': 'ana@example.com' };
export const BEN = { 'x-forwarded-user': 'ben@example.com' };
export const MACHINE = 'studio-mac';
/** The one item in the hub, Ana's. */
export const ITEM = { key: 'ANA-1', title: 'Cache the prices' } as const;
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

type Headers = Record<string, string>;
export interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

/** A machine's line to the hub, with a host at its end. */
export interface TestLine {
  /** Every command the hub sent down, in order, one sent again included. */
  readonly down: Command[];
  /** The line drops and the host's process goes on: once what was crossing is through, nothing crosses until `mend`, and what the host says waits. */
  drop(): Promise<void>;
  /** The line is back: the hub sends again every command the host has not answered. */
  mend(): void;
  /** The host's process ends and a new one starts, as after a restart of the machine. */
  restart(): Promise<void>;
  /** Carries once, now, what waits to cross either way. */
  cross(): Promise<void>;
  close(): Promise<void>;
}

type Call = (as: Headers, path: string, method?: string, body?: unknown) => Promise<Answer>;

/** Calls a hub's routes as a person its proxy signed in. */
function caller(app: { request: TestApp['app']['request'] }, origin: string): Call {
  return async (as, path, method = 'GET', body) => {
    const res = await app.request(path, { method, headers: { ...as, origin, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  };
}

const originOf = (t: TestApp): string => new URL(t.ctx.config.PUBLIC_URL).origin;

/** The admin's switch: whether people may name their own machine as a host. */
async function allowHosts(call: Call, on: boolean, as: Headers = ANA): Promise<string> {
  const text = (await call(ANA, '/api/v1/text/read?address=sprout')).body['text'] as string;
  expect(text).toContain(`own_machines: ${!on}`);
  const r = await call(as, '/api/v1/text/write', 'POST', { writes: [{ address: 'sprout', text: text.replace(`own_machines: ${!on}`, `own_machines: ${on}`) }] });
  return (r.body['results'] as { status: string }[] | undefined)?.[0]?.status ?? String(r.status);
}

interface Made {
  readonly ids: readonly string[];
  readonly orgId: string;
  /** The runtime's own agent, which holds the shared host's line. */
  readonly runtime?: Headers;
}

/** The line the runtime's own agent holds for every person's conversations. */
export const SHARED = 'shared';

/** Ana signs in first, so she is the hub's admin; then Ben. */
async function people(t: TestApp): Promise<Made> {
  const call = caller(t.app, originOf(t));
  const ids: string[] = [];
  for (const h of [ANA, BEN]) ids.push((await call(h, '/api/v1/me')).body['userId'] as string);
  const orgId = (await t.ctx.db.query<{ org_id: string }>('select org_id from users where id = $1', [ids[0]]))[0]!.org_id;
  return { ids, orgId };
}

/** A hub as it is first set up: nobody may name a machine yet. */
const bare = world(people);
/** A hub whose admin allowed hosts, where Ana named her machine. */
async function naming(t: TestApp): Promise<Made> {
  const made = await people(t);
  const call = caller(t.app, originOf(t));
  expect(await allowHosts(call, true)).toBe('saved');
  expect((await call(ANA, `/api/v1/hosts/${MACHINE}`, 'PUT')).status).toBe(200);
  // An item of Ana's, to send to her machine.
  const ws = ((await call(ANA, '/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!;
  expect((await call(ANA, `/api/v1/workspaces/${ws.slug}/documents`, 'POST', { yaml: WORK })).status).toBe(201);
  const item = await call({ ...ANA, 'idempotency-key': crypto.randomUUID() }, '/api/v1/items', 'PUT', { kind: 'SW', title: 'Cache the prices', owner: 'me' });
  expect(item.status).toBeLessThan(300);
  return made;
}
/** The hub knows the kind of connector that reads a repository, so a test may give Ana's space one. */
const named = world(naming, { connectors: [gitConnector as Connector] });
/** The catalog's agent templates: everyone holds all but `HELD`. `LIVE` has no agent of its own, so no conversation runs on it; `JOB` and `UNHOSTED` are personal jobs, which the hub fires and no person's conversation runs on, and only `JOB` runs on the shared host. */
export const CODER = 'code-helper';
export const HELD = 'repo-writer';
export const JOB = 'day-writer';
export const UNHOSTED = 'week-writer';
const LIVE = 'shop-lookup';
const TEMPLATES = [
  ...[CODER, HELD].map((key) => ({ blueprint: 'agent_template', key, title: key, fields: { version: 1, discipline: 'change', tested: 'passed' } })),
  { blueprint: 'agent_template', key: JOB, title: JOB, fields: { version: 1, discipline: 'work', tested: 'passed', runs: 'personal', hosted: true } },
  { blueprint: 'agent_template', key: UNHOSTED, title: UNHOSTED, fields: { version: 1, discipline: 'work', tested: 'passed', runs: 'personal' } },
  { blueprint: 'agent_template', key: LIVE, title: LIVE, fields: { version: 1, runs: 'live' } },
];
const catalog = Object.assign(
  async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.endsWith('/v1/access/lets-in')) return Response.json({ letsIn: !String(init?.body).includes(`agent_template:${HELD}`) });
    return Response.json({ entities: TEMPLATES, total: TEMPLATES.length });
  },
  { preconnect: () => undefined },
);

/** The same hub with Graft beside it: its admin turned the shared host on, the runtime's own agent holds its line, and the catalog lists the templates that run there. */
const sharing = world(
  async (t) => {
    const made = await naming(t);
    const call = caller(t.app, originOf(t));
    const text = (await call(ANA, '/api/v1/text/read?address=sprout')).body['text'] as string;
    const saved = await call(ANA, '/api/v1/text/write', 'POST', { writes: [{ address: 'sprout', text: text.replace('shared: false', 'shared: true') }] });
    expect((saved.body['results'] as { status: string }[])[0]?.status).toBe('saved');
    const ws = ((await call(ANA, '/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!;
    const minted = await call(ANA, '/api/v1/tokens', 'POST', { name: 'runtime', kind: 'automation', workspace: ws.slug, role: 'viewer', agent: 'Graft' });
    expect(minted.status).toBeLessThan(300);
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, made.orgId, 'catalog-ask', 'ask-token');
    return { ...made, runtime: { authorization: `Bearer ${minted.body['token'] as string}` } };
  },
  { env: { JOB_RUNNER: JSON.stringify({ events: 'https://graft-events.example.com/v1/events', token: 'env:GRAFT_TOKEN' }), CATALOG_ASK: JSON.stringify({ url: 'https://catalog.example.com', token: 'catalog-ask' }) } },
);

/** `bare` is the hub before its admin allowed hosts; without it, hosts are allowed and Ana named `MACHINE`; `shared` turns the shared host on too. */
export async function hostBench(o: { readonly bare?: boolean; readonly shared?: boolean; readonly meter?: Meter } = {}) {
  // No model credential: a conversation on a machine needs none of the hub's.
  const t = await (o.bare ? bare : o.shared ? sharing : named)({ ...(o.meter ? { meter: o.meter } : {}), ...(o.shared ? { fetch: catalog } : {}) });
  const app = createHubApp(t.ctx, { sprout: { chats: hostedChats(t.ctx), conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX) } });
  const origin = originOf(t);
  const call = caller(app, origin);
  const { ids, orgId, runtime } = t.made;
  const key = (as: Headers, machine = MACHINE): HostKey => ({ orgId, userId: as === ANA ? ids[0]! : ids[1]!, machine });

  const allow = (on: boolean, as: Headers = ANA): Promise<string> => allowHosts(call, on, as);
  const name = (as: Headers, machine = MACHINE): Promise<Answer> => call(as, `/api/v1/hosts/${machine}`, 'PUT');
  const open = async (as: Headers, machine = MACHINE, more: Record<string, unknown> = {}): Promise<ConversationSummary> => {
    const r = await call(as, SPROUT_API, 'POST', { host: machine, ...more });
    expect(r.status).toBe(201);
    return r.body as unknown as ConversationSummary;
  };
  const say = async (as: Headers, id: string, text: string, more: Record<string, unknown> = {}): Promise<Answer> => call(as, `${SPROUT_API}/${id}/send`, 'POST', { type: 'send', text, ...more });
  const events = (id: string): Promise<ConversationEvent[]> => eventsAfter(t.ctx.db, id, 0, 5000);
  /** Waits until the conversation's events hold what the test looks for. */
  const when = (id: string, ok: (e: ConversationEvent[]) => boolean, ms = 8000): Promise<ConversationEvent[]> => until(() => events(id), ok, ms);
  /** The answers the turns of a conversation gave, each turn's text joined, in order. */
  const said = (e: readonly ConversationEvent[]): string[] => {
    const turns = new Map<string, string>();
    for (const x of e) {
      if (x.kind === 'turn.started') turns.set(x.turn, '');
      if (x.kind === 'text') turns.set(x.turn, (turns.get(x.turn) ?? '') + x.delta);
    }
    return [...turns.values()];
  };
  /** The kinds of a conversation's events in order, an answer's pieces of text as one. */
  const kinds = (e: readonly ConversationEvent[]): string[] => e.map((x) => x.kind).filter((k, i, all) => !(k === 'text' && all[i - 1] === 'text'));
  /** The commands on their way to a person's machines that no host has answered. */
  const waiting = (as: Headers): Promise<{ id: string; command: { do: string; person?: string } }[]> => t.ctx.db.query('select id, command from sprout_host_commands where user_id = $1 order by id', [key(as).userId]);
  const ended = (e: readonly ConversationEvent[]): Extract<ConversationEvent, { kind: 'turn.ended' }>[] => e.flatMap((x) => (x.kind === 'turn.ended' ? [x] : []));

  const lines: TestLine[] = [];
  /** Starts a host on the machine and holds its line to the hub, as the machine's listener does; or, for `SHARED`, the shared host, as Graft does. */
  const connect = (as: Headers | typeof SHARED, o: Partial<ReferenceOptions> = {}, machine = MACHINE): TestLine => {
    // A long answer writes slowly, so a turn is still under way for whatever a test does to it next.
    const host = new ReferenceHost({ person: as === SHARED ? '' : as['x-forwarded-user']!, laterMs: 40, pieceMs: 100, ...o });
    const k: Line = as === SHARED ? sharedLine(orgId) : key(as, machine);
    const post = (lines: string[]): Promise<Answer> => (as === SHARED ? call(runtime!, '/api/v1/shared-host/frames', 'POST', { lines }) : call(as, `/api/v1/hosts/${machine}/frames`, 'POST', { lines }));
    const down: Command[] = [];
    let wire: Wire | undefined;
    /** The host the hub has heard from: a listener sends its hello up before it lets a command through. */
    let heard: Wire | undefined;
    let up = Promise.resolve();
    const sent = new Set<number>();
    let live = false;
    let turn = Promise.resolve();
    // One thing crosses at a time, in order, as on one line.
    const next = (run: () => Promise<void>): Promise<void> => (turn = turn.then(run, run));
    const pull = (): Promise<void> =>
      next(async () => {
        const w = wire;
        if (!live || !w || heard !== w) return;
        const rows = await commandsUnsent(t.ctx.db, k, sent);
        // The host went away during the read: the next one is sent them all again.
        if (wire !== w) return sent.clear();
        for (const r of rows) {
          const c = parseCommand(r.frame);
          if (c) down.push(c);
          w.send(r.frame);
        }
      });
    let flush = (): Promise<void> => Promise.resolve();
    const start = (): void => {
      const w = host.open();
      wire = w;
      sent.clear();
      // What the host said and the line has yet to carry: it goes up together, in order, as a listener sends it.
      const said: string[] = [];
      flush = () =>
        next(async () => {
          if (wire !== w || !live || said.length === 0) return;
          await post(said.splice(0));
          heard = w;
        });
      up = (async () => {
        for await (const line of w.lines) {
          said.push(line);
          void flush();
        }
      })();
    };
    // Each round waits for the last, so a slow machine's rounds never pile up.
    let round: Promise<void> | undefined;
    const timer = setInterval(() => {
      round ??= flush().then(pull).finally(() => (round = undefined));
    }, 10);
    live = true;
    start();
    const line: TestLine = {
      down,
      drop: () => {
        live = false;
        return turn;
      },
      mend: () => {
        sent.clear();
        live = true;
      },
      cross: () => flush().then(pull),
      restart: async () => {
        const old = wire;
        wire = undefined;
        await old?.close();
        await up;
        live = true;
        start();
      },
      close: async () => {
        clearInterval(timer);
        const old = wire;
        wire = undefined;
        live = true;
        await old?.close();
        await up;
        await turn;
      },
    };
    lines.push(line);
    return line;
  };
  const close = async (): Promise<void> => {
    for (const l of lines) await l.close();
  };
  /** The hub as a machine's listener calls it: its own API, as the person. */
  const fetchAs =
    (as: Headers): Fetch =>
    (input, init) =>
      // The test hub signs a person in by its proxy's header, so the listener's token gives way to it.
      Promise.resolve(app.request(new URL(input).pathname, { ...init, headers: { ...Object.fromEntries([...new Headers(init?.headers)].filter(([k]) => k !== 'authorization')), ...as, origin } }));
  return { t, orgId, call, runtime, key, allow, name, open, say, events, when, said, kinds, waiting, ended, connect, close, fetchAs };
}
