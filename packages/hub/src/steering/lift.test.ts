/** A cap that names what ends it lifts itself (VAN-3173): on an item done, on a record retired, and never on a name the hub does not hold. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { HttpError } from '../http.ts';
import { move, put } from '../tracking/write.ts';
import { write } from '../text/change.ts';
import { RECORD } from '../decisions/test-kit.ts';
import { steeringDoc } from './text.ts';
import { liftEnded } from './lift.ts';

const WORK = `title: Work
kind: { prefix: WK, name: Work, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start }
      - { from: doing, to: done, label: finish }
`;

async function seeded() {
  const t = await testApp();
  const head = await t.bearer('head');
  const ws = ((await t.json('/api/v1/workspaces', { headers: head.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: head.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/registries`, { method: 'POST', headers: head.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop decisions' }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, head.principal.orgId, 'hub', [
    { id: 'dept', name: 'Department', kind: 'department', steward: 'head@example.com', facets: [], topics: {}, profile: {} },
    { id: 'p1', name: 'P1', kind: 'program', parent: 'dept', steward: 'head@example.com', facets: [], topics: {}, profile: {} },
  ]);
  const made = (await put(t.ctx, head.principal, { kind: 'WK', title: 'The freeze ends with this', scope: 'p1' }, 'mk')) as { key: string };
  const steer = (text: string) => write(t.ctx, head.principal, [{ address: 'steering', text }], undefined, { surface: 'mcp' });
  const program = async () => (await steeringDoc(t.ctx, head.principal)).scopes?.['dept']?.programs?.['p1'];
  return { t, head, key: made.key, steer, program };
}

describe('a cap that names what ends it', () => {
  test('lifts when its item is done, with the rest of the steering kept, an audit line, and nothing lifted before', async () => {
    const s = await seeded();
    await s.steer(`scopes:\n  dept:\n    quiet_days: 9\n    programs:\n      p1:\n        cap: 1\n        floor: 1\n        why: one chain until the freeze lifts\n        until: ${s.key}\n`);
    expect(await liftEnded(s.t.ctx, s.head.principal.orgId)).toBe(0);
    expect((await s.program())?.cap).toBe(1);
    await move(s.t.ctx, s.head.principal, s.key, { to: 'doing' }, 'go');
    await move(s.t.ctx, s.head.principal, s.key, { to: 'done' }, 'end');
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'steering-lift'")).length).toBe(1);
    expect(await liftEnded(s.t.ctx, s.head.principal.orgId)).toBe(1);
    expect(await s.program()).toEqual({ floor: 1 });
    expect((await steeringDoc(s.t.ctx, s.head.principal)).scopes?.['dept']?.quiet_days).toBe(9);
    const lifted = await s.t.ctx.db.query<{ who: string; details: { ended: string[] } }>("select who, details from audit where what = 'steering.lift'");
    expect(lifted.map((r) => [r.who, r.details.ended])).toEqual([['hub', [s.key]]]);
    expect(await liftEnded(s.t.ctx, s.head.principal.orgId)).toBe(0);
  });

  test('lifts when its record is retired', async () => {
    const s = await seeded();
    const made = await s.t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: s.head.headers, body: JSON.stringify({ ...RECORD, status: 'accepted', deciders: ['head@example.com'] }) });
    expect(made.status).toBe(201);
    const ref = (made.body['decision'] as { ref: string }).ref;
    await s.steer(`scopes:\n  dept:\n    cap: 2\n    until: ${ref}\n`);
    expect(await liftEnded(s.t.ctx, s.head.principal.orgId)).toBe(0);
    await s.t.ctx.db.query("update decisions set status = 'deprecated'");
    expect(await liftEnded(s.t.ctx, s.head.principal.orgId)).toBe(1);
    expect((await steeringDoc(s.t.ctx, s.head.principal)).scopes?.['dept']).toBeUndefined();
  });

  test('refuses an until that names no item and no record', async () => {
    const s = await seeded();
    const said = await s.steer('scopes:\n  dept:\n    cap: 1\n    until: NOPE-404\n').then((r) => JSON.stringify(r), (e: unknown) => (e as HttpError).message);
    expect(said).toContain('until NOPE-404 names no item and no decision record');
    expect(await s.program()).toBeUndefined();
  });
});
