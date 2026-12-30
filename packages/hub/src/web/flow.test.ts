import { describe, expect, test } from 'bun:test';
import { parse } from 'yaml';
import { agent } from '../mcp/testing.ts';
import { world, type TestApp } from '../testing.ts';
import { kindNamed, shippedDef } from '../tracking/kinds.ts';
import { lifecycleOf, specOf, specProblems, templateSpec } from '../flow/shape.ts';
import { withFlow } from '../flow/write.ts';
import { editOf } from '../flow/lifecycle-edit.ts';

/** Ada's own space with a gated kind, Shop roadmap, and a work kind with one open item; Grace reads nothing there. */
const shop = world(async (t) => {
  const me = await t.bearer('ada');
  const grace = (await t.bearer('grace')).headers;
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/kinds`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop roadmap', template: 'gated', approvers: [] }) })).status).toBe(201);
  const hub = await agent(t, me.headers);
  await hub.call('vantage_write', { writes: [{ address: `${ws}/shop-work`, text: 'title: Shop work\nkind:\n  prefix: SW\n  name: Shop work\n  base: work-item\nviews: []\n' }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Cache the price list\n---\n\nThe price list answers from the cache.\n' }] });
  return { me: me.headers, orgId: me.principal.orgId, grace, ws };
});

async function headOf(t: TestApp, prefix: string, orgId: string): Promise<{ version: string; yaml: string; message: string | null }> {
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
    expect(gated.moves).toContainEqual({ from: 'shipped', to: 'building', label: 'reopen', who: ['author', 'people'], needs: ['note'] });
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
    const yaml = 'vantage: 1\ntitle: Shop\n# a comment the author keeps\nkind:\n  prefix: SHOP\n  name: Shop\n  base: delivery-gated\n  roles:\n    approver: [ada@example.com]\n    steward: [grace@example.com]\nviews:\n  - { id: context, kind: relation, title: Context }\n';
    const out = withFlow(yaml, templateSpec('expedited'), shippedDef('delivery-gated'));
    expect(out).toContain('# a comment the author keeps');
    const doc = parse(out) as { kind: { changes: { leave_out: { states: string[] } }; roles: Record<string, string[]> }; views: { id: string; kind: string }[] };
    // It names only what the path changes from its base, and draws no whole lifecycle.
    expect(doc.kind.changes.leave_out.states).toEqual(['test', 'validated']);
    expect(doc.kind.roles['steward']).toEqual(['grace@example.com']);
    expect(doc.views.map((v) => v.id)).toEqual(['context']);
  });
});

describe('the flow pages', () => {
  test("only a writer of the space opens a kind's flow or saves it, and a save writes the kind document the kind then follows", async () => {
    const t = await shop();
    const { me, orgId, grace, ws } = t.made;
    expect((await t.app.request(`/w/${ws}/flow/shop-roadmap`, { headers: grace })).status).toBe(403);
    const head = await headOf(t, `${ws}/shop-roadmap`, orgId);
    const spec = templateSpec('gated');
    const stages = [...spec.stages.slice(0, 2).map((s) => (s.entry.by === 'approval' ? { ...s, entry: { ...s.entry, approvers: ['team:qa'], selfApprove: true } } : s)), { id: 'shipped', text: 'Shipped', entry: { by: 'evidence', evidence: [{ deployment: 'production' }] } }];
    expect((await t.json(`/api/v1/kinds/${ws}:shop-roadmap/flow/preview`, { method: 'POST', headers: me, body: JSON.stringify({ stages }) })).status).toBe(200);
    expect((await t.json(`/api/v1/kinds/${ws}:shop-roadmap/flow`, { method: 'POST', headers: grace, body: JSON.stringify({ stages, expectedVersion: head.version }) })).status).toBeGreaterThanOrEqual(403);
    expect((await t.json(`/api/v1/kinds/${ws}:shop-roadmap/flow`, { method: 'POST', headers: me, body: JSON.stringify({ stages, expectedVersion: head.version }) })).status).toBe(200);
    const kind = (await kindNamed(t.ctx.db, orgId, `${ws}/shop-roadmap`))!;
    expect(kind.definition.roles['approver']).toEqual(['team:qa']);
    expect(kind.definition.moves).toContainEqual({ from: 'test', to: 'validated', label: 'approve', who: ['approver'], approval: true });
    expect(kind.definition.states.find((s) => s.id === 'shipped')!.evidence).toEqual([{ deployment: 'production' }]);
  });

  test("saving a path on a kind whose proof only shows keeps it showing, and keeps the path its file draws", async () => {
    const t = await shop();
    const { me, orgId, ws } = t.made;
    const at = `/api/v1/kinds/${ws}:shop-roadmap`;
    const send = (path: string, method: string, body: object) => t.json(`${at}/${path}`, { method, headers: me, body: JSON.stringify(body) });
    const version = async () => (await headOf(t, `${ws}/shop-roadmap`, orgId)).version;
    expect((await send('proof', 'PUT', { proof: 'shows', expectedVersion: await version() })).status).toBe(200);
    expect((await send('flow', 'POST', { ...templateSpec('gated'), expectedVersion: await version() })).status).toBe(200);
    const shows = (await kindNamed(t.ctx.db, orgId, `${ws}/shop-roadmap`))!.definition;
    expect(shows.proof).toBe('shows');
    expect(shows.moves.some((m) => (m.who ?? []).includes('proof'))).toBe(false);
    expect((await send('proof', 'PUT', { proof: 'moves', expectedVersion: await version() })).status).toBe(200);
    const moves = (await kindNamed(t.ctx.db, orgId, `${ws}/shop-roadmap`))!.definition;
    expect(moves.moves).toContainEqual({ from: 'delivery', to: 'test', label: 'deployed to test', who: ['proof'] });
  });

  test('a save the path or the kind would refuse comes back with why, and nothing is saved', async () => {
    const t = await shop();
    const { me, orgId } = t.made;
    const head = await headOf(t, 'SW', orgId);
    const wrong = await t.json('/api/v1/kinds/SW/flow', { method: 'POST', headers: me, body: JSON.stringify({ stages: [{ id: 'ok', text: 'OK', entry: { by: 'approval', role: 'approver', approvers: [], selfApprove: false, sendBack: false } }], expectedVersion: head.version }) });
    expect(wrong.status).toBe(422);
    // The open item sits in a state the expedited path does not draw: the kind refuses the save.
    const refused = await t.json('/api/v1/kinds/SW/flow', { method: 'POST', headers: me, body: JSON.stringify({ ...templateSpec('expedited'), expectedVersion: head.version }) });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect((await headOf(t, 'SW', orgId)).version).toBe(head.version);
  });

  test('any lifecycle edits by its states and moves: one that strands items is refused and names them, and a save keeps the rules the form does not show', async () => {
    const t = await shop();
    const { me, orgId } = t.made;
    const head = await headOf(t, 'SW', orgId);
    const def = (await kindNamed(t.ctx.db, orgId, 'SW'))!.definition;
    const edit = editOf(def.states, def.moves);
    // The open item stands in Open: taking Open away would strand it.
    const without = { states: edit.states.filter((s) => s.id !== 'open'), moves: edit.moves.filter((m) => m.from !== 'open' && m.to !== 'open') };
    const seen = (await t.json('/api/v1/kinds/SW/flow/preview', { method: 'POST', headers: me, body: JSON.stringify({ lifecycle: without }) })).body as { problems: string[]; impact?: { stranded: unknown[] } };
    expect(seen.problems.length + (seen.impact?.stranded.length ?? 0)).toBeGreaterThan(0);
    expect((await t.json('/api/v1/kinds/SW/flow', { method: 'POST', headers: me, body: JSON.stringify({ lifecycle: without, expectedVersion: head.version }) })).status).toBeGreaterThanOrEqual(400);
    expect((await headOf(t, 'SW', orgId)).version).toBe(head.version);
    const added = { states: [...edit.states.map((s) => (s.id === 'review' ? { ...s, text: 'Checking' } : s)), { id: 'qa', text: 'In QA', class: 'in-progress' }], moves: [...edit.moves, { from: 'review', to: 'qa', label: 'to qa', who: ['author'], approval: false, note: true }] };
    expect((await t.json('/api/v1/kinds/SW/flow', { method: 'POST', headers: me, body: JSON.stringify({ lifecycle: added, expectedVersion: head.version }) })).status).toBe(200);
    const after = (await kindNamed(t.ctx.db, orgId, 'SW'))!.definition;
    expect(after.states.find((s) => s.id === 'review')?.text).toBe('Checking');
    expect(after.moves).toContainEqual({ from: 'review', to: 'qa', label: 'to qa', who: ['author'], needs: ['note'] });
    expect(after.moves.find((m) => m.from === 'review' && m.to === 'done')?.step).toBe('check');
    // The file names only what she changed, so a fix to the base reaches the rest.
    const saved = parse((await headOf(t, 'SW', orgId)).yaml) as { kind: { lifecycle?: string; changes: unknown } };
    expect(saved.kind.changes).toEqual({ states: [{ id: 'review', text: 'Checking' }, { id: 'qa', text: 'In QA', class: 'in-progress', after: 'aside' }], moves: [{ from: 'review', to: 'qa', label: 'to qa', who: ['author'], needs: ['note'] }] });
    expect(saved.kind.lifecycle).toBeUndefined();
  });
});
