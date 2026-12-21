/** The Organization room: moving a thing with its preview and Undo, and a steward's narrower room. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { person } from '../mcp/testing.ts';

const TREE = `source: hub
scopes:
  - id: harbor
    name: Harbor
    kind: organization
  - id: finance
    name: Finance
    kind: department
    parent: harbor
    steward: grace@example.com
  - id: payments
    name: Payments
    kind: program
    parent: finance
    steward: steward@example.com
  - id: ledger
    name: Ledger
    kind: program
    parent: finance
workspaces:
  fin: finance
  pay: payments
`;

/** Fin and Pay under the tree, a viewer on Pay, the payments steward, and a stranger. */
const organization = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  const viewer = (await t.bearer('viewer')).principal.userId;
  for (const name of ['Fin', 'Pay']) await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name }) });
  await (await person(t, ada)).call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  await t.json('/api/v1/workspaces/pay/grants', { method: 'POST', headers: ada, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: viewer }) });
  return { ada, steward: (await t.bearer('steward')).headers, stranger: (await t.bearer('stranger')).headers };
});

describe('the Organization room', () => {
  test('moving a thing previews what it reaches, applies, and undoes', async () => {
    const t = await organization();
    const { ada } = t.made;
    const recent = async () => (await pageModel(t, '/admin/organization?tab=move', ada, 'admin-organization')).view.move!.recent;
    await t.json('/api/v1/workspaces/fin/documents', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Checkout flow', yaml: 'title: Checkout flow\nviews: []\n' }) });
    const plan = { steps: [{ thing: 'fin/checkout-flow', workspace: 'pay' }], message: 'Payments took over checkout' };
    const dry = (await t.json('/api/v1/reorganizations', { method: 'POST', headers: ada, body: JSON.stringify({ ...plan, dryRun: true }) })).body as { dryRun: boolean; moves: { from: string; to: string }[] };
    expect(dry).toMatchObject({ dryRun: true, moves: [{ from: 'fin/checkout-flow', to: 'pay/checkout-flow' }] });
    expect(await recent()).toEqual([]);
    const done = (await t.json('/api/v1/reorganizations', { method: 'POST', headers: ada, body: JSON.stringify(plan) })).body as { id: string };
    expect((await recent())[0]).toMatchObject({ id: done.id, undone: false });
    expect((await t.json(`/api/v1/reorganizations/${done.id}/undo`, { method: 'POST', headers: ada, body: '{}' })).status).toBe(200);
    expect((await recent()).map((r) => [r.message, r.undone])).toEqual([
      ['Undid: Payments took over checkout', false],
      ['Payments took over checkout', true],
    ]);
  });

  test('a steward opens the room narrowed to their own scope, with no access tab and no View as; anyone else is refused', async () => {
    const t = await organization();
    const { steward, stranger } = t.made;
    const m = (await pageModel(t, '/admin/organization?tab=access', steward, 'admin-organization')).view.org;
    expect(m.tree.map((r) => r.name)).toEqual(['Payments']);
    expect(m.tab).toBe('scope');
    expect(m.tabs.map((x) => x.id)).toEqual(['scope', 'rules', 'move']);
    expect(m.node?.grid.rows.find((r) => r.who === 'viewer@example.com')?.viewAs).toBeUndefined();
    expect((await t.app.request('/admin/organization', { headers: stranger })).status).toBe(403);
  });
});
