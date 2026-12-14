/** A kind's save names what it breaks, and a space shows its setup nobody used (VAN-3179 points 6 and 8). */
import { describe, expect, test } from 'bun:test';
import { headVersionOf, pageModel, settleModels, testApp } from '../testing.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { unusedSetup } from './unused.ts';
import { kindImpact } from './impact.ts';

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
/** The kind with its review stage taken away. */
const NO_REVIEW = KIND.replace('      - { id: review, text: In review, class: in-progress }\n', '').replace(/ {6}- \{ from: (open, to: review|review, to: done).*\n/g, '');
const FOLDED = { columns: [{ name: 'To do', states: ['open'] }, { name: 'Working', states: ['review'] }, { name: 'Done', states: ['done', 'dropped'] }] };

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string; id: string };
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop work', yaml: KIND }) })).status).toBe(201);
  const save = async (yaml: string) => t.json(`/api/v1/workspaces/${ws.slug}/documents/shop-work`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, ws.slug, 'shop-work') }) });
  const view = (id: string, body: unknown) => t.json(`/api/v1/workspaces/${ws.slug}/boards/SHOP/views/${id}`, { method: 'PUT', headers: ada.headers, body: JSON.stringify(body) });
  const query = (slug: string, q: string, space?: string) => t.json(`/api/v1/queries/${slug}`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ name: slug, query: q, ...(space ? { space } : {}) }) });
  const kind = async () => (await kindNamed(t.ctx.db, ada.principal.orgId, `${ws.slug}/shop-work`))!;
  return { t, ada, ws, save, view, query, kind };
}

describe('a save of a kind names the setup it breaks (VAN-3179 point 6)', () => {
  test('taking a stage away that a board view folds and a saved query names is refused, naming each; nothing is saved', async () => {
    const { save, view, query, kind } = await seeded();
    expect((await view('flow', { name: 'Flow', ...FOLDED })).status).toBe(200);
    expect((await query('in-review', 'kind: SHOP state: review')).status).toBe(201);
    expect((await query('other-review', 'state: review')).status).toBe(201);
    const r = await save(NO_REVIEW);
    expect(r.status).toBe(400);
    const error = String(r.body['error']);
    expect(error).toContain('breaks 2 pieces of setup');
    expect(error).toContain('board view "Flow"');
    expect(error).toContain('its columns no longer fit');
    expect(error).toContain('saved query "in-review"');
    expect(error).toContain('its query names state review');
    // A query that names no kind and is shared nowhere reads no list of this space, so the save does not answer for it.
    expect(error).not.toContain('other-review');
    expect((await kind()).definition.states.map((s) => s.id)).toContain('review');
  });

  test('taking a field away that a view lays swimlanes by is refused; once the view no longer names it, the save goes through', async () => {
    const { save, view, kind } = await seeded();
    await view('by-size', { name: 'By size', lanes: 'l-size' });
    const unsized = KIND.replace(', labels: [{ name: size, type: choice, choices: [S, M, L] }]', '');
    const refused = await save(unsized);
    expect(refused.status).toBe(400);
    expect(String(refused.body['error'])).toContain('its swimlanes group by field size');
    await view('by-size', { name: 'By size' });
    expect((await save(unsized)).status).toBe(200);
    expect((await kind()).definition.labels.map((l) => l.name)).not.toContain('size');
  });

  test('a save that touches no setup goes through, and the impact names the items its restate map moves', async () => {
    const { t, ada, save, kind } = await seeded();
    await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title: 'Check the till' }) });
    await t.json('/api/v1/items/SHOP-1/move', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ to: 'review' }) });
    const k = await kind();
    const after = { ...k.definition, states: k.definition.states.filter((s) => s.id !== 'review') };
    const stranded = await kindImpact(t.ctx.db, k, after);
    expect(stranded.stranded).toEqual([{ state: 'review', text: 'In review', items: 1, keys: ['SHOP-1'] }]);
    const moved = await kindImpact(t.ctx.db, k, after, { review: 'open' });
    expect(moved.moves).toEqual([{ state: 'review', text: 'In review', items: 1, keys: ['SHOP-1'], to: 'open', toText: 'Open' }]);
    expect(moved.breaks).toEqual([]);
    expect((await save(NO_REVIEW.replace('lifecycle: flow,', 'lifecycle: flow, restate: { review: open },'))).status).toBe(200);
  });

  test('the flow editor hears what a save would break before it saves', async () => {
    const { t, ada, ws } = await seeded();
    const made = await t.json(`/api/v1/workspaces/${ws.slug}/kinds`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop roadmap', template: 'expedited', approvers: [] }) });
    expect(made.status).toBe(201);
    const flow = `/api/v1/kinds/${ws.slug}:shop-roadmap/flow`;
    const stages = [
      { id: 'test', text: 'In test', entry: { by: 'evidence', evidence: [{ deployment: 'test' }] } },
      { id: 'shipped', text: 'Shipped', entry: { by: 'evidence', evidence: [{ deployment: 'production' }] } },
    ];
    expect((await t.json(flow, { method: 'POST', headers: ada.headers, body: JSON.stringify({ stages, expectedVersion: await headVersionOf(t, ws.slug, 'shop-roadmap') }) })).status).toBe(200);
    await t.json(`/api/v1/queries/in-test`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ name: 'In test', query: `kind: ${ws.slug}/shop-roadmap state: test` }) });
    const preview = await t.json(`${flow}/preview`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ stages: stages.slice(1) }) });
    expect(preview.status).toBe(200);
    const impact = preview.body['impact'] as { breaks: { what: string; name: string; why: string }[] };
    expect(impact.breaks).toEqual([expect.objectContaining({ what: 'saved query', name: 'In test', why: 'its query names state test' })]);
  });
});

describe('a person puts back any saved version of a kind (VAN-3179 point 6)', () => {
  test('the flow page lists the saved versions; one put back saves as the newest, and one that would break setup is refused', async () => {
    const { t, ada, ws, save, view, kind } = await seeded();
    expect((await save(NO_REVIEW)).status).toBe(200);
    const page = async () => (await pageModel(t, `/w/${ws.slug}/flow/shop-work`, ada.headers, 'flow')).view.versions!;
    const listed = await page();
    expect(listed.list.map((v) => [v.id === listed.head, v.by])).toEqual([[true, expect.any(String)], [false, expect.any(String)]]);
    const [now, first] = listed.list;
    const restore = (version: string, expectedVersion: string) => t.json(`/api/v1/documents/${listed.document}/restore`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ version, expectedVersion }) });
    expect((await restore(first!.id, now!.id)).status).toBe(200);
    expect((await kind()).definition.states.map((s) => s.id)).toContain('review');
    // A board now folds the review stage, so the version without it would break the board.
    await view('flow', { name: 'Flow', ...FOLDED });
    const again = await page();
    expect(again.list).toHaveLength(3);
    const refused = await restore(now!.id, again.head);
    expect(refused.status).toBe(400);
    expect(String(refused.body['error'])).toContain('board view "Flow"');
    expect((await kind()).definition.states.map((s) => s.id)).toContain('review');
  });
});

describe("a space's unused setup (VAN-3179 point 8)", () => {
  test('a stage no item entered, a view nobody opened, and a shared query nobody ran show; running the query takes it off', async () => {
    const { t, ada, ws, view, query } = await seeded();
    await view('flow', { name: 'Flow', ...FOLDED });
    await query('shop-open', 'kind: SHOP state: open', ws.slug);
    await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title: 'Check the till' }) });
    // Everything was made a while ago, and the item has stood in open since.
    await t.ctx.db.query("update item_kinds set created_at = now() - interval '200 days' where workspace_id = $1", [ws.id]);
    await t.ctx.db.query("update saved_queries set created_at = now() - interval '200 days', opened_at = now() - interval '120 days' where slug = 'shop-open'");
    const boards = (await t.ctx.db.query<{ settings: { boards: Record<string, { made: string }[]> } }>('select settings from workspaces where id = $1', [ws.id]))[0]!.settings.boards;
    for (const views of Object.values(boards)) for (const v of views) v.made = '2026-01-01';
    await t.ctx.db.query("update workspaces set settings = jsonb_set(settings, '{boards}', $2::jsonb) where id = $1", [ws.id, JSON.stringify(boards)]);
    const space = (await t.ctx.db.query<{ id: string; slug: string; settings: Record<string, unknown> }>('select id, slug, settings from workspaces where id = $1', [ws.id]))[0]!;
    const before = await unusedSetup(t.ctx.db, ada.principal.orgId, space);
    expect(before.lines.map((l) => [l.what, l.name])).toEqual([
      ['stage', 'In review in Shop work'],
      ['stage', 'Done in Shop work'],
      ['board view', 'Flow'],
      ['saved query', 'shop-open'],
    ]);
    expect(before.lines.find((l) => l.what === 'saved query')?.remove).toEqual({ savedQuery: 'shop-open' });
    await t.json(`/api/v1/items?query=${encodeURIComponent('saved: shop-open')}`, { headers: ada.headers });
    const after = await unusedSetup(t.ctx.db, ada.principal.orgId, space);
    expect(after.lines.map((l) => l.what)).not.toContain('saved query');
    // An item that enters a stage takes it off, read the same before the worker folds the move and after.
    await t.json('/api/v1/items/SHOP-1/move', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ to: 'review' }) });
    await t.json('/api/v1/items/SHOP-1/move', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ to: 'done' }) });
    const entered = (await unusedSetup(t.ctx.db, ada.principal.orgId, space)).lines.map((l) => l.name);
    expect(entered).toEqual(['Flow']);
    await settleModels(t.ctx);
    expect((await unusedSetup(t.ctx.db, ada.principal.orgId, space)).lines.map((l) => l.name)).toEqual(entered);
    // A rebuild from the whole log keeps what the folds kept.
    const kept = await t.ctx.db.query('select kind_id, state, last_at from stage_entries order by kind_id, state');
    await t.ctx.db.query("update feed_bookmarks set version = -1 where name = 'stage-entries'");
    await settleModels(t.ctx);
    expect(await t.ctx.db.query('select kind_id, state, last_at from stage_entries order by kind_id, state')).toEqual(kept);
    // An agent reads the same list at the space's address.
    const read = await t.json(`/api/v1/text/read?address=${encodeURIComponent(`${ws.slug}#unused`)}`, { headers: ada.headers });
    expect(String(read.body['text'])).toContain('board view  Flow  never used');
  });
});
