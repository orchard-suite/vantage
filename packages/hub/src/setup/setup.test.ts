/** A kind's save names what it breaks, a space shows its setup nobody used, and its leads clean it up (VAN-3179 points 6 and 8). */
import { describe, expect, test } from 'bun:test';
import { headVersionOf, pageModel, settleModels, world, type TestApp } from '../testing.ts';
import { runAction } from '../mcp/item-tools.ts';
import { kindNamed, type KindDef } from '../tracking/kinds.ts';
import { sharedIn } from '../tracking/saved-query.ts';
import { dashboardAt } from '../dashboards/repo.ts';
import { put } from '../tracking/write.ts';
import { distance, kindDiff } from './kind-diff.ts';
import { unusedSetup } from './unused.ts';

const KIND = `title: Shop work
kind: { prefix: SHOP, name: Shop work, lifecycle: flow, labels: [{ name: size, type: choice, choices: [S, M, L] }] }
views:
  - id: flow
    kind: lifecycle
    title: How shop work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: review, text: In review, class: in-progress }
      - { id: done, text: Done, class: done }
      - { id: dropped, text: Dropped, class: parked }
    moves:
      - { from: open, to: review, label: start, who: [author] }
      - { from: review, to: done, label: finish, who: [author] }
      - { from: open, to: done, label: finish, who: [author] }
      - { from: open, to: dropped, label: drop, who: [author] }
`;
const PROPOSALS = 'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n';
/** The kind with its review stage taken away. */
const NO_REVIEW = KIND.replace('      - { id: review, text: In review, class: in-progress }\n', '').replace(/ {6}- \{ from: (open, to: review|review, to: done).*\n/g, '');
const FOLDED = { columns: [{ name: 'To do', states: ['open'] }, { name: 'Working', states: ['review'] }, { name: 'Done', states: ['done', 'dropped'] }] };

/** Space shop: ada owns it, bo writes in it, and it holds the shop work kind and a proposal kind. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: false });
  const bo = await t.bearer('bo', { admin: false });
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string; id: string };
  await t.json(`/api/v1/workspaces/${ws.slug}/members`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'author' }] }) });
  for (const yaml of [KIND, PROPOSALS]) await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) });
  return { ada: { headers: ada.headers, principal: ada.principal }, bo: { headers: bo.headers, principal: bo.principal }, ws: { slug: ws.slug, id: ws.id } };
});

async function seeded() {
  const t = await shop();
  const { ada, bo, ws } = t.made;
  const save = async (yaml: string) => t.json(`/api/v1/workspaces/${ws.slug}/documents/shop-work`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, ws.slug, 'shop-work') }) });
  const view = (id: string, body: unknown) => t.json(`/api/v1/workspaces/${ws.slug}/boards/SHOP/views/${id}`, { method: 'PUT', headers: ada.headers, body: JSON.stringify(body) });
  const query = (slug: string, q: string, space?: string, by = ada) => t.json(`/api/v1/queries/${slug}`, { method: 'PUT', headers: by.headers, body: JSON.stringify({ name: slug, query: q, ...(space ? { space } : {}) }) });
  const kind = async () => (await kindNamed(t.ctx.db, ada.principal.orgId, `${ws.slug}/shop-work`))!;
  const space = async () => (await t.ctx.db.query<{ id: string; slug: string; settings: Record<string, unknown> }>('select id, slug, settings from workspaces where id = $1', [ws.id]))[0]!;
  return { t, ada, bo, ws, save, view, query, kind, space };
}

const stagesOf = async (kind: () => Promise<{ definition: KindDef }>) => (await kind()).definition.states.map((s) => s.id);

describe('a save of a kind names the setup it breaks (VAN-3179 point 6)', () => {
  test('a save that strands a board view or a saved query is refused, names each, and saves nothing; once the setup no longer names it, it goes through', async () => {
    const { save, view, query, kind } = await seeded();
    await view('flow', { name: 'Flow', ...FOLDED });
    await view('by-size', { name: 'By size', lanes: 'l-size' });
    await query('in-review', 'kind: SHOP state: review');
    // A query that names no kind and is shared nowhere reads no list of this space, so the save does not answer for it.
    await query('other-review', 'state: review');
    const unsized = NO_REVIEW.replace(', labels: [{ name: size, type: choice, choices: [S, M, L] }]', '');
    const r = await save(unsized);
    expect(r.status).toBe(400);
    const error = String(r.body['error']);
    for (const named of ['board view "Flow"', 'board view "By size"', 'saved query "in-review"']) expect(error).toContain(named);
    expect(error).not.toContain('other-review');
    expect(await stagesOf(kind)).toContain('review');
    await view('by-size', { name: 'By size' });
    const sized = await save(KIND.replace(', labels: [{ name: size, type: choice, choices: [S, M, L] }]', ''));
    expect(sized.status).toBe(200);
  });

  test('the flow editor hears what a save would break before it saves', async () => {
    const { t, ada, ws } = await seeded();
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/kinds`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop roadmap', template: 'expedited', approvers: [] }) })).status).toBe(201);
    const flow = `/api/v1/kinds/${ws.slug}:shop-roadmap/flow`;
    const stages = [
      { id: 'test', text: 'In test', entry: { by: 'evidence', evidence: [{ deployment: 'test' }] } },
      { id: 'shipped', text: 'Shipped', entry: { by: 'evidence', evidence: [{ deployment: 'production' }] } },
    ];
    expect((await t.json(flow, { method: 'POST', headers: ada.headers, body: JSON.stringify({ stages, expectedVersion: await headVersionOf(t, ws.slug, 'shop-roadmap') }) })).status).toBe(200);
    await t.json('/api/v1/queries/in-test', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ name: 'In test', query: `kind: ${ws.slug}/shop-roadmap state: test` }) });
    const preview = await t.json(`${flow}/preview`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ stages: stages.slice(1) }) });
    expect(preview.status).toBe(200);
    expect((preview.body['impact'] as { breaks: unknown[] }).breaks).toEqual([expect.objectContaining({ what: 'saved query', name: 'In test' })]);
  });

  test('a version put back that would break setup is refused like any save', async () => {
    const { t, ada, ws, save, view, kind } = await seeded();
    expect((await save(NO_REVIEW)).status).toBe(200);
    const versions = async () => (await pageModel(t, `/w/${ws.slug}/flow/shop-work`, ada.headers, 'flow')).view.versions!;
    const listed = await versions();
    const [now, first] = listed.list;
    const restore = (version: string, expectedVersion: string) => t.json(`/api/v1/documents/${listed.document}/restore`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ version, expectedVersion }) });
    expect((await restore(first!.id, now!.id)).status).toBe(200);
    expect(await stagesOf(kind)).toContain('review');
    await view('flow', { name: 'Flow', ...FOLDED });
    const refused = await restore(now!.id, (await versions()).head);
    expect(refused.status).toBe(400);
    expect(String(refused.body['error'])).toContain('board view "Flow"');
    expect(await stagesOf(kind)).toContain('review');
  });
});

describe('a kind is built on a base, never copied from it (VAN-3179 point 3)', () => {
  test("a new kind on another space's kind follows it, so a fix to the base reaches it, and its flow page names each change it draws against that base", async () => {
    const { t, ada, ws, save } = await seeded();
    // A chain of bases ends at a shipped kind.
    const shop = KIND.replace('name: Shop work, lifecycle', 'name: Shop work, base: work-item, lifecycle');
    expect((await save(shop)).status).toBe(200);
    const dock = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Dock' }) })).body as { slug: string };
    const made = await t.json(`/api/v1/workspaces/${dock.slug}/kinds`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Dock work', base: `${ws.slug}/shop-work` }) });
    expect(made.status).toBe(201);
    const page = async () => (await pageModel(t, `/w/${dock.slug}/flow/dock-work`, ada.headers, 'flow')).view.origin;
    expect(await page()).toEqual({ name: 'Shop work in Shop', href: `/w/${ws.slug}/flow/shop-work`, own: false, lines: [] });
    expect((await save(shop.replace('text: In review', 'text: Checking'))).status).toBe(200);
    const docked = async () => (await kindNamed(t.ctx.db, ada.principal.orgId, `${dock.slug}/dock-work`))!.definition;
    expect((await docked()).states.map((s) => s.text)).toContain('Checking');
    const own = `title: Dock work\nkind: { name: Dock work, base: ${ws.slug}/shop-work, lifecycle: flow }\nviews:\n  - id: flow\n    kind: lifecycle\n    title: How dock work moves\n    states:\n      - { id: open, text: Open, class: not-started }\n      - { id: done, text: Done, class: done }\n      - { id: dropped, text: Dropped, class: parked }\n    moves:\n      - { from: open, to: done, label: finish, who: [owner] }\n      - { from: open, to: dropped, label: drop, who: [author] }\n`;
    const drawn = await t.json(`/api/v1/workspaces/${dock.slug}/documents/dock-work`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ yaml: own, expectedVersion: await headVersionOf(t, dock.slug, 'dock-work') }) });
    expect(drawn.status).toBe(200);
    expect(await page()).toMatchObject({ own: true, lines: ['Leaves out Checking.', 'Lets only owner move Open to Done, where the base lets author.'] });
  });
});

describe("a space's unused setup (VAN-3179 point 8)", () => {
  type Space = { id: string; slug: string; settings: Record<string, unknown> };
  const unused = async (t: TestApp, orgId: string, space: Space, at?: Date) => (await unusedSetup(t.ctx.db, orgId, space, 90, at)).lines.filter((l) => l.kind !== 'shop/shop-proposals');

  test('a stage no item entered, a view or a shared dashboard nobody opened, and a shared query nobody ran show; using each takes it off, and the stage read is the same before and after the fold and after a rebuild', async () => {
    const { t, ada, ws, view, query, space } = await seeded();
    await view('flow', { name: 'Flow', ...FOLDED });
    await query('shop-open', 'kind: SHOP state: open', ws.slug);
    await t.json('/api/v1/dashboards', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Ops', workspace: ws.slug }) });
    await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title: 'Check the till' }) });
    // Everything was made a while ago, and the item has stood in open since.
    await t.ctx.db.query("update item_kinds set created_at = now() - interval '200 days' where workspace_id = $1", [ws.id]);
    await t.ctx.db.query("update saved_queries set created_at = now() - interval '200 days', opened_at = now() - interval '120 days' where slug = 'shop-open'");
    await t.ctx.db.query("update dashboards set created_at = now() - interval '200 days' where workspace_id = $1", [ws.id]);
    const boards = (await space()).settings['boards'] as Record<string, { made: string }[]>;
    for (const views of Object.values(boards)) for (const v of views) v.made = '2026-01-01';
    await t.ctx.db.query("update workspaces set settings = jsonb_set(settings, '{boards}', $2::jsonb) where id = $1", [ws.id, JSON.stringify(boards)]);
    const orgId = ada.principal.orgId;
    expect((await unused(t, orgId, await space())).map((l) => [l.what, l.name])).toEqual([
      ['stage', 'In review in Shop work'],
      ['stage', 'Done in Shop work'],
      ['board view', 'Flow'],
      ['saved query', 'shop-open'],
      ['dashboard', 'Ops'],
    ]);
    await t.json(`/api/v1/items?query=${encodeURIComponent('saved: shop-open')}`, { headers: ada.headers });
    await pageModel(t, `/dashboard/${ws.slug}/ops`, ada.headers, 'dashboard');
    expect((await unused(t, orgId, await space())).map((l) => l.what)).not.toContain('saved query');
    expect((await unused(t, orgId, await space())).map((l) => l.what)).not.toContain('dashboard');
    for (const to of ['review', 'done']) await t.json('/api/v1/items/SHOP-1/move', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ to }) });
    const entered = (await unused(t, orgId, await space())).map((l) => l.name);
    expect(entered).toEqual(['Flow']);
    await settleModels(t.ctx);
    expect((await unused(t, orgId, await space())).map((l) => l.name)).toEqual(entered);
    const kept = await t.ctx.db.query('select kind_id, state, last_at from stage_entries order by kind_id, state');
    await t.ctx.db.query("update feed_bookmarks set version = -1 where name = 'stage-entries'");
    await settleModels(t.ctx);
    expect(await t.ctx.db.query('select kind_id, state, last_at from stage_entries order by kind_id, state')).toEqual(kept);
  });

  test("only a lead accepts a clean-up proposal; then the view and the shared dashboard are gone and the query is its owner's own again", async () => {
    const { t, ada, bo, ws, view, query, space } = await seeded();
    await view('flow', { name: 'Flow' });
    await query('shop-open', 'kind: SHOP state: open', ws.slug, bo);
    await t.json('/api/v1/dashboards', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Ops', workspace: ws.slug }) });
    const body = `Nobody used these in 90 days.\n\n\`\`\`proposal\nreason: Nobody used them.\nevidence: [${ws.slug}#unused]\nchanges:\n  - { id: c1, do: board, space: ${ws.slug}, board: SHOP, view: flow, remove: true }\n  - { id: c2, do: query, space: ${ws.slug}, query: shop-open, unshare: true }\n  - { id: c3, do: dashboard, space: ${ws.slug}, dashboard: ops, remove: true }\n\`\`\`\n`;
    const made = await put(t.ctx, bo.principal, { kind: 'PROP', title: 'Clean up unused setup', body, owner: 'ada@example.com' }, 'cleanup-1');
    const refused = await runAction(t.ctx, bo.principal, { item: made.key, accept: true }).then(() => undefined, (e: unknown) => e);
    expect(refused).toBeInstanceOf(Error);
    expect(await sharedIn(t.ctx.db, ada.principal.orgId, ws.id, 'shop-open')).toBeDefined();
    expect(await dashboardAt(t.ctx.db, ws.id, 'ops')).toBeDefined();
    await runAction(t.ctx, ada.principal, { item: made.key, accept: true });
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/boards/SHOP`, { headers: ada.headers })).body['views']).toEqual([]);
    expect(await sharedIn(t.ctx.db, ada.principal.orgId, ws.id, 'shop-open')).toBeUndefined();
    expect(await dashboardAt(t.ctx.db, ws.id, 'ops')).toBeUndefined();
    expect((await t.json('/api/v1/queries/shop-open', { headers: bo.headers })).status).toBe(200);
    const later = new Date(Date.now() + 200 * 86_400_000);
    expect((await unused(t, ada.principal.orgId, await space(), later)).filter((l) => l.what !== 'stage')).toEqual([]);
  });
});

describe('how far a kind moved from its base (VAN-3179 point 8)', () => {
  type Shape = Pick<KindDef, 'states' | 'moves' | 'labels'>;
  const BASE = {
    states: [
      { id: 'open', text: 'Open', class: 'not-started' },
      { id: 'doing', text: 'Doing', class: 'in-progress' },
      { id: 'done', text: 'Done', class: 'done' },
      { id: 'dropped', text: 'Dropped', class: 'parked' },
    ],
    moves: [
      { from: 'open', to: 'doing', label: 'start', who: ['author', 'owner'] },
      { from: 'doing', to: 'done', label: 'finish', who: ['author'] },
      { from: 'open', to: 'dropped', label: 'drop', who: ['owner'] },
      { from: 'doing', to: 'open', label: 'back', free: true },
    ],
    labels: [{ name: 'size', type: 'choice', choices: ['S', 'M', 'L'] }],
  } as Shape;

  test('each change counts once: a move to a stage left out counts with the stage, and a free move dropped is no narrowing', () => {
    expect(distance(kindDiff(BASE, BASE))).toBe(0);
    const def = {
      states: [{ ...BASE.states[0]!, text: 'To do' }, BASE.states[1]!, { id: 'review', text: 'In review', class: 'in-progress' }, BASE.states[2]!],
      moves: [{ from: 'open', to: 'doing', label: 'start', who: ['owner'] }, { from: 'doing', to: 'review', label: 'ask', who: ['author'] }],
      labels: [...BASE.labels, { name: 'till', type: 'text' }],
    } as Shape;
    const d = kindDiff(BASE, def);
    expect(d.narrowed.map((n) => `${n.from}>${n.to}`)).toEqual(['open>doing', 'doing>done']);
    expect(distance(d)).toBe(6);
  });
});
