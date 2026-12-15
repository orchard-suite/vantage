/** A hub with a catalog and a job runtime on a fake network, an admin, two people, and a team workspace: what the job tests start from. */
import { expect } from 'bun:test';
import { world, type FakeCall, type TestApp } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { forgetRuns } from './meter.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask' };
export const RUNNER = { events: 'https://runtime-events.example.com/v1/events', token: 'job-runner', pages: 'https://runtime.example.com/' };
const template = (key: string, runs: string, tools: string) => ({ blueprint: 'agent_template', key, title: key, fields: { version: 2, owner: 'lead@example.com', runs, tools, model: 'claude-model', tested: 'passed' } });
const briefing = { blueprint: 'agent_template', key: 'day-brief', title: 'Day brief', fields: { version: 1, owner: 'lead@example.com', runs: 'personal', tools: 'journal: machine', model: 'claude-model', tested: 'passed', fits: 'personal', settings: 'times: morning 07:00, afternoon 13:00, end of day 17:00', work: 'each' } };
const classifier = { blueprint: 'agent_template', key: 'classifier', title: 'Classifier', fields: { version: 1, owner: 'lead@example.com', runs: 'personal', tools: 'vantage: machine', model: 'claude-model', tested: 'passed', fits: 'personal', fence: 'own' } };
export const TEMPLATES = [template('goal-coach', 'personal', 'journal: person; items: machine'), template('tidy-up', 'workspace', 'items: machine'), template('brief-writer', 'item', 'items: machine'), briefing, classifier];

/** What the fake network answers: the runtime's statuses for each event in turn (202 after they run out), the catalog's templates and agent_run rows, and whether the runtime holds each person's grant (a person it does not name gets no answer, as from a runtime that knows no pass). A test answers a call of its own with `also`, before these. */
export interface Net {
  readonly calls: FakeCall[];
  templates: unknown[];
  also?: (call: FakeCall) => Response | undefined;
  statuses: { status: number; error?: string }[];
  runs: unknown[][];
  grants: Map<string, boolean>;
  down: boolean;
}

function network(): Net & { fetch: typeof fetch } {
  const net: Net = { calls: [], templates: [...TEMPLATES], statuses: [], runs: [], grants: new Map(), down: false };
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const call: FakeCall = { url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined };
      net.calls.push(call);
      const own = net.also?.(call);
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
      if (url.includes('/v1/query')) return Response.json({ columns: ['install', 'person', 'state', 'cost_usd', 'requested_at', 'run_id'], rows: net.runs.map((values) => ({ blueprint: 'agent_run', key: String(values[5]), values })) });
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
