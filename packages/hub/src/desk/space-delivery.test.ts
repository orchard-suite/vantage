/** A workspace job's delivery is its workspace's admins' (VAN-5040 point 8): each reads it on their Desk, each is told once, any may undo it, and no other member sees it. */
import { describe, expect, test } from 'bun:test';
import { ran, seeded } from '../jobs/fixture.ts';
import { installJob } from '../jobs/install-write.ts';
import { makeRule } from '../jobs/rules.ts';
import { liveInstalls } from '../jobs/install.ts';
import { endsPass } from '../jobs/ends.ts';
import { personNotifications } from '../notify/notify.ts';
import type { Principal } from '../auth/principal.ts';
import { note, put } from '../tracking/write.ts';
import { stateById } from '../tracking/store.ts';
import { recentRuns } from './acts.ts';
import { deliveriesOf } from './delivery.ts';

const WORK = 'title: Floor work\nkind: { prefix: FW, name: Floor work, base: work-item }\nviews: []\n';

async function world() {
  const s = await seeded();
  const { t, ada, bob, cy, wsId } = s;
  // cy owns the workspace; ada is a Platform admin; bob is an author there and neither.
  await t.ctx.db.query('update workspaces set owner_user_id = $1 where id = $2', [cy.principal.userId, wsId]);
  const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
  expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'FW', title: 'Sweep the bay', owner: 'me' }, 'p1');
  const fire = (run: string, at = new Date()) => t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at, sent_at) values ($1, $2, $3, null, $4, '{}', $5, $5)", [`f-${run}`, ada.principal.orgId, tidy.id, run, at]);
  const job = (run: string): Principal => ({ ...ada.principal, run, surface: 'mcp', agent: { id: 'tidy-up', label: 'Tidy up' }, background: { kind: 'routine', ref: tidy.id } });
  const delivered = async (p: Principal) => deliveriesOf(t.ctx, p, await recentRuns(t.ctx, p, 14, 50));
  return { ...s, tidy, fire, job, delivered };
}

describe("a space job's delivery", () => {
  test("shows in each admin's Inbox with the space's name, and on no other member's", async () => {
    const { t, ada, bob, cy, fire, job, delivered } = await world();
    await fire('run-1');
    await note(t.ctx, job('run-1'), 'FW-1', 'Swept half of it.', 'n1');
    for (const admin of [cy, ada]) expect((await delivered(admin.principal)).map((d) => [d.run, d.template, d.space, d.words])).toEqual([['run-1', 'tidy-up', 'Shop floor', 'a note']]);
    expect(await delivered(bob.principal)).toEqual([]);
    expect((await t.json('/api/v1/desk/deliveries/run-1/look', { method: 'POST', headers: bob.headers })).status).toBe(404);
    expect((await t.json('/api/v1/desk/deliveries/run-1/look', { method: 'POST', headers: cy.headers })).status).toBe(200);
  });

  test("a person's own job, fenced or not, stays its person's alone, even to an admin", async () => {
    const { t, ada, bob, delivered } = await world();
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const brief = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at, sent_at, report) values ('f-own', $1, $2, $3, 'run-own', '{}', now(), now(), 'brief')", [ada.principal.orgId, brief.id, bob.principal.userId]);
    expect((await recentRuns(t.ctx, bob.principal, 14, 50)).map((r) => [r.run, r.space])).toEqual([['run-own', null]]);
    expect((await recentRuns(t.ctx, ada.principal, 14, 50)).map((r) => r.run)).toEqual([]);
    expect(await delivered(ada.principal)).toEqual([]);
  });

  test('tells each admin once, in the app, naming the space; no other member', async () => {
    const { t, ada, bob, cy, tidy, fire, job } = await world();
    const now = new Date();
    await fire('run-1', now);
    await note(t.ctx, job('run-1'), 'FW-1', 'Swept half of it.', 'n1');
    await ran(t.ctx.db, { install: tidy.id, run: 'run-1', state: 'done', cost: 0.1, at: now.toISOString() });
    await endsPass(t.ctx, ada.principal.orgId, now);
    const told = async (p: Principal) => (await personNotifications(t.ctx, p.userId)).filter((n) => n.kind === 'job');
    for (const admin of [cy, ada]) {
      const notes = await told(admin.principal);
      expect(notes.map((n) => n.title)).toEqual(['tidy-up in Shop floor finished its run']);
      expect(notes[0]!.body).toContain('It made a note');
    }
    expect(await told(bob.principal)).toEqual([]);
  });

  test('any admin may undo the whole run, and the undo is in their name', async () => {
    const { t, bob, cy, fire, job } = await world();
    await fire('run-1');
    await put(t.ctx, job('run-1'), { item: 'FW-1', labels: { due: '2027-01-15' } }, 'l1');
    expect((await t.json('/api/v1/desk/deliveries/run-1/undo', { headers: bob.headers })).status).toBe(404);
    expect((await t.json('/api/v1/desk/deliveries/run-1/undo', { method: 'POST', headers: { ...bob.headers, 'idempotency-key': 'b1' } })).status).toBe(404);
    const plan = await t.json('/api/v1/desk/deliveries/run-1/undo', { headers: cy.headers });
    expect(plan.body['undoable']).toBe(true);
    const done = await t.json('/api/v1/desk/deliveries/run-1/undo', { method: 'POST', headers: { ...cy.headers, 'idempotency-key': 'u1' } });
    expect(done.status).toBe(200);
    const fw1 = (await t.ctx.db.query<{ id: string }>("select id from items where key = 'FW-1'"))[0]!.id;
    expect((await stateById(t.ctx.db, fw1))!.labels['due'] ?? null).toBeNull();
    expect((await t.ctx.db.query<{ by_user: string }>("select distinct by_user from undone_events where run = 'run-1'")).map((r) => r.by_user)).toEqual([cy.principal.userId]);
  });
});
