import { describe, expect, test } from 'bun:test';
import { parse } from 'yaml';
import { agent } from '../mcp/testing.ts';
import { itemPage, pageModel, testApp } from '../testing.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { lifecycleOf, specOf, specProblems, templateSpec } from '../flow/shape.ts';
import { withFlow } from '../flow/write.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { carrierTarget } from '../tracking/commit-target.ts';

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  return { t, me, ws };
}

const make = (t: Awaited<ReturnType<typeof testApp>>, headers: Record<string, string>, ws: string, body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${ws}/kinds`, { method: 'POST', headers, body: JSON.stringify(body) });

async function headOf(t: Awaited<ReturnType<typeof testApp>>, prefix: string, orgId: string): Promise<{ version: string; yaml: string; message: string | null }> {
  const k = (await kindNamed(t.ctx.db, orgId, prefix))!;
  const [row] = await t.ctx.db.query<{ version: string; yaml: string; message: string | null }>('select v.id as version, v.yaml, v.message from documents d join versions v on v.id = d.head_version_id where d.id = $1', [k.document_id]);
  return row!;
}

describe('a path read from a lifecycle and written back', () => {
  test('both templates come back from the lifecycle they write, gates, roles, and send back included', () => {
    for (const t of ['expedited', 'gated'] as const) {
      const spec = templateSpec(t);
      const w = lifecycleOf(spec);
      expect(specOf(w.states, w.moves, w.roles)).toEqual({ stages: spec.stages.map((s) => ({ ...s, description: undefined })) });
    }
    const gated = lifecycleOf(templateSpec('gated'));
    expect(gated.moves).toContainEqual({ from: 'test', to: 'building', label: 'send back', who: ['approver'], approval: true, needs: ['note'] });
    expect(gated.moves.filter((m) => m.from === 'shipped' && (m.who ?? []).includes('proof'))).toEqual([]);
    expect(gated.moves).toContainEqual({ from: 'shipped', to: 'building', label: 'reopen', who: ['author'], people: true, needs: ['note'] });
  });

  test('a gate may name a role every kind has, which names its own people', () => {
    const spec = { stages: [{ id: 'ok', text: 'Signed off', entry: { by: 'approval' as const, role: 'author', approvers: ['ignored@example.com'], selfApprove: false, sendBack: true } }, { id: 'shipped', text: 'Shipped', entry: { by: 'evidence' as const, evidence: [{ deployment: 'production' }] } }] };
    const w = lifecycleOf(spec);
    expect(w.roles).toEqual({});
    expect(w.moves).toContainEqual({ from: 'delivery', to: 'ok', label: 'approve', who: ['author'], approval: true, self_approve: false });
    expect(specOf(w.states, w.moves, w.roles)!.stages[0]!.entry).toEqual({ by: 'approval', role: 'author', approvers: [], selfApprove: false, sendBack: true });
  });

  test('a path that ships on an approval, or names nothing, is refused in plain words', () => {
    const bad = { stages: [{ id: 'ok', text: 'OK', entry: { by: 'approval' as const, role: 'approver', approvers: [], selfApprove: false, sendBack: false } }] };
    expect(specProblems(bad).join(' ')).toContain('evidence must put an item there');
    expect(specProblems({ stages: [{ id: 'shipped', text: 'Shipped', entry: { by: 'evidence', evidence: [{ branch: ' ' }] } }] }).join(' ')).toContain('nothing named');
  });

  test("writing a path keeps the rest of the document as its author wrote it", () => {
    const yaml = 'vantage: 1\ntitle: Shop\n# a comment the author keeps\nkind:\n  prefix: SHOP\n  name: Shop\n  base: delivery-gated\n  roles:\n    approver: [ada@example.com]\n    steward: [lin@example.com]\nviews:\n  - { id: context, kind: relation, title: Context }\n';
    const out = withFlow(yaml, templateSpec('expedited'), []);
    expect(out).toContain('# a comment the author keeps');
    const doc = parse(out) as { kind: { lifecycle: string; roles: Record<string, string[]> }; views: { id: string; kind: string }[] };
    expect(doc.kind.lifecycle).toBe('lifecycle');
    expect(doc.kind.roles['steward']).toEqual(['lin@example.com']);
    expect(doc.views.map((v) => v.id)).toEqual(['context', 'lifecycle']);
  });
});

describe('the flow pages', () => {
  test('a gated kind made from its template draws its path, its gate, and who approves, and its authors may edit it', async () => {
    const { t, me, ws } = await seeded();
    const made = await make(t, me.headers, ws, { name: 'Shop roadmap', template: 'gated', approvers: ['ada@example.com'] });
    expect(made.status).toBe(201);
    const page = await pageModel(t, `/w/${ws}/flow/shop-roadmap`, me.headers, 'flow');
    expect(page.title).toBe('How Shop roadmap flows');
    const v = page.view;
    expect(v.picture).toContain('deployed to test');
    expect(v.rules.map((r) => r.html).join(' ')).toContain('approver: ada@example.com');
    expect(v.rules.map((r) => r.html).join(' ')).toContain('the person who submitted it may approve it');
    expect(v.origin).toMatchObject({ follows: 'gated' });
    expect(v.editor?.spec?.stages.map((s) => s.id)).toContain('validated');
    expect(v.head.tabs.find((x) => x.current)?.label).toBe('Lifecycle');
    // The Work tab links to it.
    expect(await (await t.app.request(`/w/${ws}?tab=work&kind=shop-roadmap`, { headers: me.headers })).text()).toContain(`/w/${ws}/flow/shop-roadmap`);
    // A reader who does not write the workspace sees the picture and no editor.
    const stranger = await t.bearer('stranger');
    expect((await t.app.request(`/w/${ws}/flow/shop-roadmap`, { headers: stranger.headers })).status).toBe(403);
  });

  test('a save from the editor writes the kind document, and the kind follows the new path', async () => {
    const { t, me, ws } = await seeded();
    await make(t, me.headers, ws, { name: 'Shop roadmap', template: 'gated', approvers: [] });
    const head = await headOf(t, `${ws}/shop-roadmap`, me.principal.orgId);
    const spec = templateSpec('gated');
    const stages = [...spec.stages.slice(0, 2).map((s) => (s.entry.by === 'approval' ? { ...s, entry: { ...s.entry, approvers: ['team:qa'], selfApprove: true } } : s)), { id: 'shipped', text: 'Shipped', entry: { by: 'evidence', evidence: [{ deployment: 'production' }] } }];
    const preview = await t.json(`/api/v1/kinds/${ws}:shop-roadmap/flow/preview`, { method: 'POST', headers: me.headers, body: JSON.stringify({ stages }) });
    expect(preview.status).toBe(200);
    expect(String(preview.body['svg'])).toContain('team:qa');
    const saved = await t.json(`/api/v1/kinds/${ws}:shop-roadmap/flow`, { method: 'POST', headers: me.headers, body: JSON.stringify({ stages, expectedVersion: head.version }) });
    expect(saved.status).toBe(200);
    const kind = (await kindNamed(t.ctx.db, me.principal.orgId, `${ws}/shop-roadmap`))!;
    expect(kind.definition.roles['approver']).toEqual(['team:qa']);
    expect(kind.definition.moves).toContainEqual({ from: 'test', to: 'validated', label: 'approve', who: ['approver'], approval: true });
    expect(kind.definition.states.find((s) => s.id === 'shipped')!.evidence).toEqual([{ deployment: 'production' }]);
    expect((await headOf(t, `${ws}/shop-roadmap`, me.principal.orgId)).message).toContain('set how its work flows');
  });

  test('a save the path or the kind would refuse comes back with why, and nothing is saved', async () => {
    const { t, me, ws } = await seeded();
    const hub = await agent(t, me.headers);
    await hub.call('vantage_write', { writes: [{ address: `${ws}/shop-work`, text: 'title: Shop work\nkind:\n  prefix: SW\n  name: Shop work\n  base: work-item\nviews: []\n' }] });
    await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Cache the price list\n---\n\nThe price list answers from the cache.\n' }] });
    const head = await headOf(t, 'SW', me.principal.orgId);
    // The page says this lifecycle is not a delivery path, and offers the templates.
    expect((await pageModel(t, `/w/${ws}/flow/SW`, me.headers, 'flow')).view.editor?.intro).toBe('Edit these steps in their document, or start over from a template.');
    const wrong = await t.json('/api/v1/kinds/SW/flow', { method: 'POST', headers: me.headers, body: JSON.stringify({ stages: [{ id: 'ok', text: 'OK', entry: { by: 'approval', role: 'approver', approvers: [], selfApprove: false, sendBack: false } }], expectedVersion: head.version }) });
    expect(wrong.status).toBe(422);
    expect(String(wrong.body['error'])).toContain('evidence must put an item there');
    // SW-1 is open, a state the expedited path does not draw: the kind refuses the save.
    const refused = await t.json('/api/v1/kinds/SW/flow', { method: 'POST', headers: me.headers, body: JSON.stringify({ ...templateSpec('expedited'), expectedVersion: head.version }) });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(String(refused.body['error'])).toContain('in state open, which the lifecycle no longer draws');
    expect((await headOf(t, 'SW', me.principal.orgId)).version).toBe(head.version);
  });

  test("an item page shows the evidence that carried its commits, and the link to how its kind flows", async () => {
    const { t, me, ws } = await seeded();
    await make(t, me.headers, ws, { name: 'Shop roadmap', template: 'expedited', approvers: [] });
    const hub = await agent(t, me.headers);
    await hub.call('vantage_write', { writes: [{ address: `${ws}/work/shop-roadmap`, text: '---\ntitle: Ship the cart\n---\n\nThe cart ships.\n' }] });
    const [row] = await t.ctx.db.query<{ id: string }>("select id from items where key = 'AUTH-1'");
    const before = (await stateById(t.ctx.db, row!.id, false))!;
    const target = carrierTarget('deployed', { repository: 'github.com/acme/shop', name: 'production', at: '2026-03-02T10:00:00.000Z', sha: 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0' });
    await t.ctx.db.transaction((tx) => append(tx, { orgId: me.principal.orgId, itemId: row!.id, before, data: { type: 'linked', rel: 'proof', target }, actor: HUB, key: undefined, answer: 'linked', named: () => [] }));
    const page = await itemPage(t, `/w/${ws}/work/AUTH-1`, me.headers);
    expect(page.standing?.rows).toEqual([{ text: 'Deployed to production', repo: 'acme/shop', full: `github.com/acme/shop@${target.split('@').pop()?.slice(0, 40) ?? ''}`.replace(/@.*$/, '@a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0'), sha: 'a1b2c3d4', at: '2026-03-02T10:00:00.000Z' }]);
    expect(page.flow).toEqual({ href: `/w/${ws}/flow/shop-roadmap`, text: 'How Shop roadmap flows' });
  });
});
