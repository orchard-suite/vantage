/** What a job's run made is its delivery (VAN-5040): read from the run's own events, listed once, opened, undone whole, and told once. */
import { describe, expect, test } from 'bun:test';
import { seeded } from '../jobs/fixture.ts';
import { makeRule } from '../jobs/rules.ts';
import { liveInstalls } from '../jobs/install.ts';
import { endsPass } from '../jobs/ends.ts';
import { personNotifications } from '../notify/notify.ts';
import type { Principal } from '../auth/principal.ts';
import { move, note, put } from '../tracking/write.ts';
import { stateById } from '../tracking/store.ts';
import { recentRuns } from './acts.ts';
import { deliveriesOf, deliveryHref, deliveryWords } from './delivery.ts';
import { timelineOf } from './panel.ts';
import { saveDocument } from '../documents/save.ts';
import { SAMPLE_YAML, pageModel } from '../testing.ts';

const WORK = 'title: Home work\nkind: { prefix: HW, name: Home work, base: work-item }\nviews: []\n';

async function world() {
  const s = await seeded();
  const { t, ada, bob } = s;
  await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
  const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
  const fire = (run: string, at = new Date()) => t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at, sent_at) values ($1, $2, $3, $4, $5, '{}', $6, $6)", [`f-${run}`, ada.principal.orgId, install.id, bob.principal.userId, run, at]);
  const home = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${home}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, bob.principal, { kind: 'HW', title: 'Fix the gate', owner: 'me' }, 'p1');
  await put(t.ctx, bob.principal, { kind: 'HW', title: 'Paint the shed', owner: 'me' }, 'p2');
  const job = (run: string): Principal => ({ ...bob.principal, run, surface: 'mcp', agent: { id: 'day-brief', label: 'Day brief' }, background: { kind: 'routine', ref: install.id } });
  const delivered = async () => deliveriesOf(t.ctx, bob.principal, await recentRuns(t.ctx, bob.principal, 14, 50));
  return { ...s, install, fire, home, job, delivered };
}

describe("a job's delivery", () => {
  test('says what a run made in plain words, one tap to each thing, and leaves out a run that made nothing', async () => {
    const { t, home, fire, job, delivered } = await world();
    await fire('run-1');
    await fire('run-2');
    await note(t.ctx, job('run-1'), 'BOB-1', 'The hinge came today.', 'n1');
    await note(t.ctx, job('run-1'), 'BOB-2', 'Paint is bought.', 'n2');
    await move(t.ctx, job('run-1'), 'BOB-1', { to: 'doing' }, 'm1');
    const list = await delivered();
    expect(list.map((d) => d.run)).toEqual(['run-1']);
    expect(list[0]!.words).toBe('2 notes, a move');
    expect(list[0]!.things).toEqual([
      { kind: 'note', title: 'BOB-1 (Fix the gate)', href: `/w/${home}/work/BOB-1` },
      { kind: 'note', title: 'BOB-2 (Paint the shed)', href: `/w/${home}/work/BOB-2` },
      { kind: 'move', title: 'BOB-1 (Fix the gate) to doing', href: `/w/${home}/work/BOB-1` },
    ]);
    expect(list[0]!.fresh).toBe(true);
    expect(deliveryWords([], 0)).toBe('nothing');
  });

  test('a page a run writes is in its delivery, once, whether the run made it or wrote it again', async () => {
    const { t, bob, home, fire, job, delivered } = await world();
    await fire('run-1');
    const made = await t.json(`/api/v1/workspaces/${home}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Morning brief', yaml: SAMPLE_YAML }) });
    expect(made.status).toBe(201);
    const doc = (await t.ctx.db.query<{ id: string; workspace_id: string }>("select id, workspace_id from documents where name = 'Morning brief'"))[0]!;
    // Nothing the person wrote by hand is a delivery.
    expect(await delivered()).toEqual([]);
    const write = (title: string) => saveDocument(t.ctx, { orgId: bob.principal.orgId, workspaceId: doc.workspace_id, documentId: doc.id, yaml: SAMPLE_YAML.replace('title: Sample', `title: ${title}`), authorUserId: bob.principal.userId, writer: job('run-1'), who: bob.principal.userId, surface: 'mcp' });
    await write('Brief for Monday');
    await write('Brief for Monday, again');
    const list = await delivered();
    expect(list.map((d) => [d.run, d.words])).toEqual([['run-1', 'a page']]);
    expect(list[0]!.things[0]).toMatchObject({ kind: 'page', title: 'Morning brief' });
  });

  test('the timeline shows the run as one line that opens its delivery, and never its notes or moves again', async () => {
    const { t, bob, fire, job, delivered } = await world();
    await fire('run-1');
    await note(t.ctx, job('run-1'), 'BOB-1', 'The hinge came today.', 'n1');
    await note(t.ctx, bob.principal, 'BOB-2', 'My own note.', 'n2');
    const runs = await recentRuns(t.ctx, bob.principal, 14, 50);
    const list = await timelineOf(t.ctx, bob.principal, { runs, acts: [], delivered: await delivered() });
    const run = list.find((e) => e.id === 'rrun-1')!;
    expect(run).toMatchObject({ text: 'day-brief made a note', href: deliveryHref('run-1'), run: { made: 'a note' } });
    expect(list.filter((e) => e.who.kind === 'agent')).toEqual([]);
    expect(list.some((e) => e.text.includes('BOB-2'))).toBe(true);
  });

  test('opening a delivery makes it not new, for its person alone', async () => {
    const { t, ada, bob, fire, job, delivered } = await world();
    await fire('run-1');
    await note(t.ctx, job('run-1'), 'BOB-1', 'The hinge came today.', 'n1');
    expect((await t.json('/api/v1/desk/deliveries/run-1/look', { method: 'POST', headers: ada.headers })).status).toBe(404);
    expect((await t.json('/api/v1/desk/deliveries/run-1/look', { method: 'POST', headers: bob.headers })).status).toBe(200);
    expect((await delivered())[0]!.fresh).toBe(false);
  });

  test('Undo says first what it takes back, then takes back the whole run as its person', async () => {
    const { t, ada, bob, fire, job } = await world();
    await fire('run-1');
    await note(t.ctx, job('run-1'), 'BOB-1', 'Started it.', 'n1');
    await put(t.ctx, job('run-1'), { item: 'BOB-1', labels: { due: '2027-01-15' } }, 'l1');
    expect((await t.json('/api/v1/desk/deliveries/run-1/undo', { headers: ada.headers })).status).toBe(404);
    const plan = await t.json('/api/v1/desk/deliveries/run-1/undo', { headers: bob.headers });
    expect(String((plan.body['lines'] as string[])[0])).toContain('would undo 1 change');
    expect(plan.body['undoable']).toBe(true);
    // A run that only wrote notes has nothing to take back, and says so.
    await fire('run-2');
    await note(t.ctx, job('run-2'), 'BOB-2', 'Only a note.', 'n2');
    const talk = await t.json('/api/v1/desk/deliveries/run-2/undo', { headers: bob.headers });
    expect(talk.body).toEqual({ lines: ['Nothing it did can be undone: what it wrote and made stays.'], undoable: false });
    const hw1 = async () => stateById(t.ctx.db, (await t.ctx.db.query<{ id: string }>("select id from items where key = 'BOB-1'"))[0]!.id);
    expect((await hw1())!.labels['due']).toBe('2027-01-15');
    const done = await t.json('/api/v1/desk/deliveries/run-1/undo', { method: 'POST', headers: { ...bob.headers, 'idempotency-key': 'u1' } });
    expect(done.status).toBe(200);
    expect((await hw1())!.labels['due'] ?? null).toBeNull();
  });

  test('a run that made something tells its person once, opening its delivery; one that made nothing tells nobody', async () => {
    const { t, net, bob, install, fire, job } = await world();
    const now = new Date();
    await fire('run-1', now);
    await fire('run-2', now);
    await note(t.ctx, job('run-1'), 'BOB-1', 'The hinge came today.', 'n1');
    net.runs = [
      [install.id, 'bob@example.com', 'done', 0.1, now.toISOString(), 'run-1'],
      [install.id, 'bob@example.com', 'done', 0.1, now.toISOString(), 'run-2'],
    ];
    await endsPass(t.ctx, bob.principal.orgId, now);
    const jobs = (await personNotifications(t.ctx, bob.principal.userId)).filter((n) => n.kind === 'job');
    expect(jobs.length).toBe(1);
    expect(jobs[0]!.body).toContain('It made a note');
    expect(jobs[0]!.body).toContain(`${t.ctx.config.PUBLIC_URL}${deliveryHref('run-1')}`);
  });

  test("a job's run has a page of its own, even when the runtime never reached the hub", async () => {
    const { t, bob, fire } = await world();
    await fire('run-1');
    const { view } = await pageModel(t, '/runs/run-1', bob.headers, 'run');
    expect(view.job?.template).toBe('day-brief');
    expect(view.job?.status.text).toBe('Waiting');
    expect(view.job?.times.map((x) => x.label)).toEqual(['Fired']);
    expect(view.steps).toEqual([]);
  });
});
