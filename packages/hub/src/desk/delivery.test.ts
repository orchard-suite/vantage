/** What a job's run made is its delivery (VAN-5040): read from the run's own events, opened and undone only by its person, and told once. */
import { describe, expect, test } from 'bun:test';
import { RUNNER, TEMPLATES } from '../jobs/fixture.ts';
import { makeRule } from '../jobs/rules.ts';
import { liveInstalls } from '../jobs/install.ts';
import { endsPass } from '../jobs/ends.ts';
import { forgetRuns } from '../jobs/meter.ts';
import { personNotifications } from '../notify/notify.ts';
import type { Principal } from '../auth/principal.ts';
import { move, note, put } from '../tracking/write.ts';
import { stateById } from '../tracking/store.ts';
import { putSecret } from '../secrets.ts';
import { saveDocument } from '../documents/save.ts';
import { SAMPLE_YAML, world } from '../testing.ts';
import { recentRuns } from './acts.ts';
import { deliveriesOf, deliveryHref } from './delivery.ts';

const WORK = 'title: Home work\nkind: { prefix: HW, name: Home work, base: work-item }\nviews: []\n';

/** The catalog and the job runtime, as the hub reaches them: the day brief template, and the runs each test names. */
let runs: unknown[][] = [];
const network = Object.assign(
  async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/v1/entities')) return Response.json({ entities: TEMPLATES });
    if (url.includes('/v1/query')) return Response.json({ columns: ['install', 'person', 'state', 'cost_usd', 'requested_at', 'run_id'], rows: runs.map((values) => ({ blueprint: 'agent_run', key: String(values[5]), values })) });
    if (url === RUNNER.events || url.includes('/v1/ingest/')) return Response.json({}, { status: 202 });
    return new Response('{"error":"no route"}', { status: 404 });
  },
  { preconnect: () => undefined },
);

/** Grace's day brief, installed by Ada the admin, with two items of Grace's own for its runs to act on. */
const shop = world(
  async (t) => {
    const ada = await t.bearer('ada', { admin: true });
    const grace = await t.bearer('grace');
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'job-runner', 'runner-secret');
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === grace.principal.userId))!.id;
    const home = ((await t.json('/api/v1/workspaces', { headers: grace.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${home}/documents`, { method: 'POST', headers: grace.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    const gate = (await put(t.ctx, grace.principal, { kind: 'HW', title: 'Fix the gate', owner: 'me' }, 'p1')).key;
    const shed = (await put(t.ctx, grace.principal, { kind: 'HW', title: 'Paint the shed', owner: 'me' }, 'p2')).key;
    return { ada: ada.headers, grace, install, home, gate, shed };
  },
  { env: { CATALOG_ASK: JSON.stringify({ url: 'https://catalog.example.com', token: 'catalog-ask' }), JOB_RUNNER: JSON.stringify(RUNNER) }, fetch: network },
);

async function seeded() {
  forgetRuns();
  runs = [];
  const t = await shop();
  const { grace, install } = t.made;
  const fire = (run: string, at = new Date()) => t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at, sent_at) values ($1, $2, $3, $4, $5, '{}', $6, $6)", [`f-${run}`, grace.principal.orgId, install, grace.principal.userId, run, at]);
  const job = (run: string): Principal => ({ ...grace.principal, run, surface: 'mcp', agent: { id: 'day-brief', label: 'Day brief' }, background: { kind: 'routine', ref: install } });
  const delivered = async () => deliveriesOf(t.ctx, grace.principal, await recentRuns(t.ctx, grace.principal, 14, 50));
  return { t, ...t.made, fire, job, delivered };
}

describe("a job's delivery", () => {
  test('lists each thing a run made once, a page written twice as one, and leaves out a run that made nothing and what the person wrote by hand', async () => {
    const { t, grace, home, gate, shed, fire, job, delivered } = await seeded();
    await fire('run-1');
    await fire('run-2');
    await note(t.ctx, job('run-1'), gate, 'The hinge came today.', 'n1');
    await note(t.ctx, job('run-1'), shed, 'Paint is bought.', 'n2');
    await move(t.ctx, job('run-1'), gate, { to: 'doing' }, 'm1');
    await note(t.ctx, grace.principal, shed, 'My own note.', 'n3');
    expect((await t.json(`/api/v1/workspaces/${home}/documents`, { method: 'POST', headers: grace.headers, body: JSON.stringify({ name: 'Morning brief', yaml: SAMPLE_YAML }) })).status).toBe(201);
    const doc = (await t.ctx.db.query<{ id: string; workspace_id: string }>("select id, workspace_id from documents where name = 'Morning brief'"))[0]!;
    const write = (title: string) => saveDocument(t.ctx, { orgId: grace.principal.orgId, workspaceId: doc.workspace_id, documentId: doc.id, yaml: SAMPLE_YAML.replace('title: Sample', `title: ${title}`), authorUserId: grace.principal.userId, writer: job('run-1'), who: grace.principal.userId, surface: 'mcp' });
    await write('Brief for Monday');
    await write('Brief for Monday, again');
    const list = await delivered();
    expect(list.map((d) => d.run)).toEqual(['run-1']);
    expect(list[0]!.things.filter((x) => x.kind !== 'page').map((x) => [x.kind, x.href])).toEqual([
      ['note', `/w/${home}/work/${gate}`],
      ['note', `/w/${home}/work/${shed}`],
      ['move', `/w/${home}/work/${gate}`],
    ]);
    expect(list[0]!.things.map((x) => x.kind).sort()).toEqual(['move', 'note', 'note', 'page']);
  });

  test('only its person opens a delivery or undoes it; Undo says first what it takes back, then takes back the whole run', async () => {
    const { t, ada, grace, gate, shed, fire, job, delivered } = await seeded();
    await fire('run-1');
    await note(t.ctx, job('run-1'), gate, 'Started it.', 'n1');
    await put(t.ctx, job('run-1'), { item: gate, labels: { due: '2027-01-15' } }, 'l1');
    expect((await t.json('/api/v1/desk/deliveries/run-1/look', { method: 'POST', headers: ada })).status).toBe(404);
    expect((await t.json('/api/v1/desk/deliveries/run-1/undo', { headers: ada })).status).toBe(404);
    expect((await t.json('/api/v1/desk/deliveries/run-1/undo', { method: 'POST', headers: { ...ada, 'idempotency-key': 'u0' } })).status).toBe(404);
    expect((await t.json('/api/v1/desk/deliveries/run-1/look', { method: 'POST', headers: grace.headers })).status).toBe(200);
    expect((await delivered())[0]!.fresh).toBe(false);
    const plan = await t.json('/api/v1/desk/deliveries/run-1/undo', { headers: grace.headers });
    expect([String((plan.body['lines'] as string[])[0]), plan.body['undoable']]).toEqual([expect.stringContaining('would undo 1 change'), true]);
    // A run that only wrote notes has nothing to take back.
    await fire('run-2');
    await note(t.ctx, job('run-2'), shed, 'Only a note.', 'n2');
    expect((await t.json('/api/v1/desk/deliveries/run-2/undo', { headers: grace.headers })).body['undoable']).toBe(false);
    const due = async () => (await stateById(t.ctx.db, (await t.ctx.db.query<{ id: string }>('select id from items where key = $1', [gate]))[0]!.id))!.labels['due'] ?? null;
    expect(await due()).toBe('2027-01-15');
    expect((await t.json('/api/v1/desk/deliveries/run-1/undo', { method: 'POST', headers: { ...grace.headers, 'idempotency-key': 'u1' } })).status).toBe(200);
    expect(await due()).toBeNull();
  });

  test('a run that made something tells its person once, opening its delivery; one that made nothing tells nobody', async () => {
    const { t, grace, install, gate, fire, job } = await seeded();
    const now = new Date();
    await fire('run-1', now);
    await fire('run-2', now);
    await note(t.ctx, job('run-1'), gate, 'The hinge came today.', 'n1');
    runs = [
      [install, 'grace@example.com', 'done', 0.1, now.toISOString(), 'run-1'],
      [install, 'grace@example.com', 'done', 0.1, now.toISOString(), 'run-2'],
    ];
    await endsPass(t.ctx, grace.principal.orgId, now);
    await endsPass(t.ctx, grace.principal.orgId, now);
    const told = (await personNotifications(t.ctx, grace.principal.userId)).filter((n) => n.kind === 'job');
    expect(told.map((n) => n.body.includes(`${t.ctx.config.PUBLIC_URL}${deliveryHref('run-1')}`))).toEqual([true]);
  });
});
