/** The Organization room: the scope tree with each row's steward, spaces, and health; a scope's access grid; moving a thing with its preview and Undo; and a steward's narrower room. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

const TREE = `source: hub
scopes:
  - id: harbor
    name: Harbor
    kind: organization
  - id: finance
    name: Finance
    kind: department
    parent: harbor
    steward: fay@example.com
  - id: payments
    name: Payments
    kind: program
    parent: finance
    steward: tess@example.com
  - id: ledger
    name: Ledger
    kind: program
    parent: finance
workspaces:
  fin: finance
  pay: payments
`;

describe('the Organization room', () => {
  let t: TestApp;
  let ada: Record<string, string>;
  let bob: string;
  const org = async (path: string, headers = ada) => (await pageModel(t, path, headers, 'admin-organization')).view;

  beforeAll(async () => {
    t = await testApp();
    ada = (await t.bearer('ada', { admin: true })).headers;
    bob = (await t.bearer('bob')).principal.userId;
    await t.bearer('tess');
    for (const name of ['Fin', 'Pay']) await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name }) });
    await (await agent(t, ada)).call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    await t.json('/api/v1/workspaces/pay/grants', { method: 'POST', headers: ada, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: bob }) });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('the tree shows each scope with its steward, the spaces under it, and its health', async () => {
    const m = (await org('/admin/organization')).org;
    expect(m.tree.map((r) => [r.name, r.depth, r.steward ?? '', r.spaces, r.tone])).toEqual([
      ['Harbor', 0, '', 2, 'ok'],
      ['Finance', 1, 'fay@example.com', 2, 'ok'],
      ['Ledger', 2, '', 0, 'idle'],
      ['Payments', 2, 'tess@example.com', 1, 'ok'],
    ]);
    expect(m.filters.map((f) => [f.id, f.n])).toEqual([
      ['all', undefined],
      ['look', 0],
      ['nospace', 1],
      ['nosteward', 2],
    ]);
    expect((await org('/admin/organization?show=nospace')).org.tree.map((r) => r.name)).toEqual(['Ledger']);
  });

  test("a scope opens its room: a grid of who may open its spaces, with View as on each person, and its programs with no space", async () => {
    const n = (await org('/admin/organization?scope=finance')).org.node!;
    expect([n.name, n.steward, n.counts]).toEqual(['Finance', 'Steward fay@example.com', '2 spaces · 2 programs']);
    expect(n.crumbs.map((c) => c.name)).toEqual(['Harbor']);
    expect(n.grid.spaces.map((s) => s.name)).toEqual(['Fin', 'Pay']);
    const row = n.grid.rows.find((r) => r.who === 'bob@example.com')!;
    expect(row).toMatchObject({ what: 'person', roles: ['', 'viewer'], viewAs: { id: bob } });
    expect(n.findings.map((f) => f.title)).toContain('1 program has no space');
  });

  test('moving a thing previews what it reaches, applies, lists, and undoes', async () => {
    await t.json('/api/v1/workspaces/fin/documents', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Checkout flow', yaml: 'title: Checkout flow\nviews: []\n' }) });
    const plan = { steps: [{ thing: 'fin/checkout-flow', workspace: 'pay' }], message: 'Payments took over checkout' };
    const dry = (await t.json('/api/v1/reorganizations', { method: 'POST', headers: ada, body: JSON.stringify({ ...plan, dryRun: true }) })).body as { dryRun: boolean; moves: { from: string; to: string }[] };
    expect(dry).toMatchObject({ dryRun: true, moves: [{ from: 'fin/checkout-flow', to: 'pay/checkout-flow' }] });
    expect((await org('/admin/organization?tab=move')).move!.recent).toEqual([]);
    const done = (await t.json('/api/v1/reorganizations', { method: 'POST', headers: ada, body: JSON.stringify(plan) })).body as { id: string };
    const moved = (await org('/admin/organization?tab=move')).move!;
    expect(moved.recent[0]).toMatchObject({ id: done.id, message: 'Payments took over checkout', moves: '1 thing', undone: false });
    expect(moved.spaces.map((s) => s.slug)).toEqual(['fin', 'pay']);
    expect((await t.json(`/api/v1/reorganizations/${done.id}/undo`, { method: 'POST', headers: ada, body: '{}' })).status).toBe(200);
    const after = (await org('/admin/organization?tab=move')).move!.recent;
    expect(after.map((r) => [r.message, r.undone])).toEqual([
      ['Undid: Payments took over checkout', false],
      ['Payments took over checkout', true],
    ]);
  });

  test('a steward opens the room narrowed to their own scope, with no approvals or access tab', async () => {
    const tess = (await t.bearer('tess')).headers;
    const m = (await org('/admin/organization?tab=access', tess)).org;
    expect(m.tree.map((r) => r.name)).toEqual(['Payments']);
    expect(m.narrowed).toBe('You read the 1 area you lead.');
    expect(m.tab).toBe('scope');
    expect(m.tabs.map((x) => x.id)).toEqual(['scope', 'rules', 'move']);
    expect(m.node?.name).toBe('Payments');
    expect(m.node?.grid.rows.find((r) => r.who === 'bob@example.com')?.viewAs).toBeUndefined();
    const sam = (await t.bearer('sam')).headers;
    expect((await t.app.request('/admin/organization', { headers: sam })).status).toBe(403);
  });

  test('every tab answers for an admin: rules, approvals, and access with a person', async () => {
    expect((await org('/admin/organization?tab=rules')).rules?.scopes.map((s) => s.id)).toContain('payments');
    expect((await org('/admin/organization?tab=approvals')).approvals?.layers.length).toBeGreaterThan(0);
    expect((await org(`/admin/organization?tab=access&person=${bob}`)).access?.reach?.id).toBe(bob);
  });
});
