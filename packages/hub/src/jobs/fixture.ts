/** A hub with a catalog and a job runtime on a fake network, an admin, two people, and a team workspace: what the job tests start from. */
import { expect } from 'bun:test';
import { world, type FakeCall, type TestApp } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { forgetRuns } from './meter.ts';
import type { Db } from '../db/db.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask' };
export const RUNNER = { events: 'https://runtime-events.example.com/v1/events', token: 'job-runner', pages: 'https://runtime.example.com/' };
const template = (key: string, runs: string, tools: string) => ({ blueprint: 'agent_template', key, title: key, fields: { version: 2, owner: 'lead@example.com', runs, tools, model: 'claude-model', tested: 'passed' } });
const briefing = { blueprint: 'agent_template', key: 'day-brief', title: 'Day brief', fields: { version: 1, owner: 'lead@example.com', runs: 'personal', tools: 'journal: machine', model: 'claude-model', tested: 'passed', fits: 'personal', settings: 'times: morning 07:00, afternoon 13:00, end of day 17:00', work: 'each' } };
const classifier = { blueprint: 'agent_template', key: 'classifier', title: 'Classifier', fields: { version: 1, owner: 'lead@example.com', runs: 'personal', tools: 'vantage: machine', model: 'claude-model', tested: 'passed', fits: 'personal', fence: 'own' } };
export const TEMPLATES = [template('goal-coach', 'personal', 'journal: person; items: machine'), template('tidy-up', 'workspace', 'items: machine'), template('brief-writer', 'item', 'items: machine'), briefing, classifier];

/** What the fake network answers: the runtime's statuses for each event in turn (202 after they run out), the catalog's templates, and whether the runtime holds each person's grant (a person it does not name gets no answer, as from a runtime that knows no pass). A test answers a call of its own with `also`, before these. */
export interface Net {
  readonly calls: FakeCall[];
  templates: unknown[];
  also?: (call: FakeCall & Pick<Raw, 'raw' | 'signal'>) => Response | undefined | Promise<Response | undefined>;
  statuses: { status: number; error?: string }[];
  grants: Map<string, boolean>;
  down: boolean;
}

/** What a call sent when it is no text, and the signal that drops it. */
interface Raw {
  readonly raw?: RequestInit['body'];
  readonly signal?: AbortSignal | null | undefined;
}

function network(): Net & { fetch: typeof fetch } {
  const net: Net = { calls: [], templates: [...TEMPLATES], statuses: [], grants: new Map(), down: false };
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const call: FakeCall = { url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined };
      net.calls.push(call);
      const own = await net.also?.({ ...call, ...(init?.body ? { raw: init.body } : {}), signal: init?.signal });
      if (own) return own;
      if (url === RUNNER.events) {
        if (net.down) throw new TypeError('connection refused');
        const next = net.statuses.shift() ?? { status: 202 };
        return Response.json(next.error ? { error: next.error } : { state: 'queued' }, { status: next.status });
      }
      const pass = /^https:\/\/runtime-events\.example\.com\/v1\/people\/([^/]+)\/pass$/.exec(url);
      if (pass && net.grants.has(decodeURIComponent(pass[1]!))) return Response.json({ held: net.grants.get(decodeURIComponent(pass[1]!)) });
      if (url.includes('/v1/ingest/')) return Response.json(url.endsWith('/v1/ingest/runs') ? { id: 'run-1' } : {});
      if (url.includes('/v1/entities')) return Response.json({ entities: net.templates });
      return new Response('{"error":"no route"}', { status: 404 });
    },
    { preconnect: () => undefined },
  );
  return Object.assign(net, { fetch });
}

const ENV = { CATALOG_ASK: JSON.stringify(ASK), JOB_RUNNER: JSON.stringify(RUNNER) };

type Floor = { ada: Awaited<ReturnType<TestApp['bearer']>>; bob: Awaited<ReturnType<TestApp['bearer']>>; cy: Awaited<ReturnType<TestApp['bearer']>>; wsId: string };

/** The admin, two people, the runtime's and the catalog's secrets, and the team workspace. */
async function seedFloor(t: TestApp): Promise<Floor> {
  const ada = await t.bearer('ada', { admin: true });
  const bob = await t.bearer('bob');
  const cy = await t.bearer('cy');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'job-runner', 'runner-secret');
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop floor', slug: 'shop-floor' }) });
  expect(made.status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop-floor'"))[0]!.id;
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g-bob', $1, $2, 'author', 'user', $3)", [ada.principal.orgId, wsId, bob.principal.userId]);
  return { ada, bob, cy, wsId };
}

/**
 * The job tests' world: the floor seeded once in a process, and what `more`
 * adds to it, each test on a fake network of its own. `env` lays over the
 * runtime's and the catalog's settings.
 */
export function jobsWorld<T>(more: (t: TestApp, floor: Floor) => Promise<T>) {
  const start = world(
    async (t) => {
      const floor = await seedFloor(t);
      return { floor, more: await more(t, floor) };
    },
    { env: ENV, fetch: network().fetch },
  );
  return async (env: Readonly<Record<string, string>> = {}) => {
    forgetRuns();
    const net = network();
    const t = await start({ env: { ...ENV, ...env }, fetch: net.fetch });
    return { t, net, ...t.made.floor, made: t.made.more };
  };
}

const floor = jobsWorld(async () => undefined);

/** The floor and nothing more. */
export async function seeded(env: Readonly<Record<string, string>> = {}) {
  const { made: _none, ...s } = await floor(env);
  return s;
}

/** One run of an install as the hub counts it (VAN-3216): its fire, sent; its conversation, in its state; one turn that cost what it cost; and, when it says one, its last words. */
export interface Ran {
  readonly install: string;
  readonly run: string;
  readonly state: 'done' | 'failed' | 'running';
  readonly cost: number;
  readonly at?: string;
  readonly summary?: string;
}

/** Records runs as the hub keeps them, in place of what the runtime would have run: a fire the test made keeps its own, and one it did not is made sent. */
export async function ran(db: Db, ...runs: readonly Ran[]): Promise<void> {
  for (const r of runs) {
    const at = r.at ?? new Date().toISOString();
    const i = (await db.query<{ org_id: string; installed_by: string }>('select org_id, installed_by from job_installs where id = $1', [r.install]))[0]!;
    await db.query(
      `insert into job_fires (id, org_id, install_id, run, at, cause, sent_at) values ($1, $2, $3, $4, $5, '{}', $5)
       on conflict (run) do update set sent_at = coalesce(job_fires.sent_at, excluded.sent_at)`,
      [`fire-${r.run}`, i.org_id, r.install, r.run, at],
    );
    const user = (await db.query<{ id: string }>('select coalesce(person, $2) as id from job_fires where run = $1', [r.run, i.installed_by]))[0]!.id;
    const state = r.state === 'running' ? 'working' : r.state;
    const conversation = (await db.query<{ id: string }>(
      `insert into sprout_conversation_rows (id, org_id, user_id, job_run, state, host) values ($1, $2, $3, $4, $5, 'sandbox')
       on conflict (job_run) where job_run is not null do update set state = excluded.state returning id`,
      [`cnv-${r.run}`, i.org_id, user, r.run, state],
    ))[0]!.id;
    await db.query('delete from sprout_turn_rows where run = $1', [r.run]);
    await db.query("insert into sprout_turn_rows (id, org_id, user_id, conversation_id, model, outcome, cost_usd, run, created_at) values ($1, $2, $3, $4, 'claude-model', $5, $6, $7, $8)", [`trn-${r.run}`, i.org_id, user, conversation, r.state === 'failed' ? 'failed' : 'done', r.cost, r.run, at]);
    if (r.summary) await db.query("insert into sprout_events (conversation_id, seq, body) values ($1, 1000, $2) on conflict do nothing", [conversation, JSON.stringify({ kind: 'text', turn: 'last', block: 0, delta: r.summary })]);
  }
  forgetRuns();
}
