import { describe, expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { loadStored } from '../documents/model.ts';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { documentForm } from '../documents/form.ts';

const OUTCOMES = `title: Initiatives
kind:
  prefix: OUT
  name: Initiatives
  base: work-item
  parts: [SW]
views: []
`;
const WORK = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
views: []
`;

const base = world(async (t) => {
  const me = await t.bearer('author');
  const hub = await agent(t, me.headers);
  await hub.call('vantage_write', { writes: [{ address: '~/outcomes', text: OUTCOMES }, { address: '~/shop-work', text: WORK }] });
  await hub.call('vantage_write', { writes: [{ address: 'OUT', text: '---\ntitle: Shoppers check out fast\n---\n\nBody.\n' }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Cache the price list\nparent: AUTH-1\n---\n\nBody.\n' }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Fix the footer\n---\n\nBody.\n' }] });
  return { me };
});

async function seeded() {
  const t = await base();
  const { me } = t.made;
  const hub = await agent(t, me.headers);
  return { t, me, hub };
}

describe("a workspace's roadmap", () => {
  test('is drawn across all its kinds, levels joined by part-of, from any query', async () => {
    const { t, me } = await seeded();
    const r = (await t.json(`/api/v1/roadmap?query=${encodeURIComponent('workspace: author parent: none')}`, { headers: me.headers })).body as { items: { key: string; partList?: { key: string }[] }[]; lanes: { id: string }[] };
    expect(r.items.map((i) => i.key).sort()).toEqual(['AUTH-1', 'AUTH-3']);
    expect(r.items.find((i) => i.key === 'AUTH-1')?.partList?.map((x) => x.key)).toEqual(['AUTH-2']);
    expect(r.lanes.map((l) => l.id)).toEqual(['now', 'next', 'later']);
    const stranger = await t.bearer('stranger');
    expect(((await t.json(`/api/v1/roadmap?query=${encodeURIComponent('workspace: author')}`, { headers: stranger.headers })).body['items'] as unknown[]).length).toBe(0);
  });

  test('has a level above and below it across kinds, and one kind among them reads with the parents that hold it', async () => {
    const { t, me } = await seeded();
    const get = async (path: string, headers: Record<string, string> = me.headers) => (await t.json(`/api/v1/roadmap${path}`, { headers })).body as Record<string, any>;
    const under = encodeURIComponent('under: AUTH-2');
    const at = await get(`/levels?query=${under}`);
    expect([at['here'].key, at['above'].map((x: { key: string }) => x.key), at['below'], at['into']]).toEqual(['AUTH-2', ['AUTH-1'], [], []]);
    expect(at['above'][0].href).toEndWith('/work/AUTH-1/parts');
    const all = encodeURIComponent('workspace: author');
    const top = await get(`/levels?query=${all}`);
    expect([top['above'], top['below'].map((x: { name: string }) => x.name), top['into'].map((x: { key: string }) => x.key)]).toEqual([[], ['Initiatives', 'Shop work'], ['AUTH-1']]);
    // From the parents alone, the level below holds their parts, each under its parent; work outside them stays out.
    const down = await get(`?query=${encodeURIComponent('key: AUTH-1')}&level=${encodeURIComponent(top['below'][1].kind)}`);
    expect(down['items'].map((i: { key: string; parent?: string }) => [i.key, i.parent]).sort()).toEqual([['AUTH-1', undefined], ['AUTH-2', 'AUTH-1']]);
    const stranger = await t.bearer('stranger');
    expect(await get(`/levels?query=${all}`, stranger.headers)).toEqual({ above: [], below: [], into: [] });
    expect((await t.json(`/api/v1/roadmap/levels?query=${under}`, { headers: stranger.headers })).status).toBe(404);
  });

  test('never leaves open work out for finished work, and pages back through every finished item once', async () => {
    const { t, me } = await seeded();
    const [{ kind_id, org_id, workspace_id }] = (await t.ctx.db.query<{ kind_id: string; org_id: string; workspace_id: string }>("select kind_id, org_id, workspace_id from items where key = 'AUTH-2'")) as [{ kind_id: string; org_id: string; workspace_id: string }];
    expect([kind_id, org_id, workspace_id].every(Boolean)).toBe(true);
    // A thousand items finished one an hour, three at each moment, copied from one the hub made.
    await t.ctx.db.query(
      `insert into item_rows select (jsonb_populate_record(r, jsonb_build_object('id', 'old' || lpad(n::text, 5, '0'), 'key', 'AUTH-' || (n + 100), 'number', n + 100, 'title', 'Old ' || n, 'class', 'done', 'state_since', now() - (n / 3) * interval '1 hour', 'parent_id', null, 'rank', null))).* from item_rows r, generate_series(1, 1000) n where r.key = 'AUTH-2'`,
    );
    type Page = { items: { key: string; class: string; ended?: string }[]; past?: { from: string; next: string } };
    const read = async (past?: string): Promise<Page> => (await t.json(`/api/v1/roadmap?query=${encodeURIComponent('workspace: author')}${past ? `&past=${encodeURIComponent(past)}` : ''}`, { headers: me.headers })).body as unknown as Page;
    const first = await read();
    expect(first.items.filter((i) => i.class !== 'done').map((i) => i.key).sort()).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    const seen = first.items.filter((i) => i.class === 'done');
    let next = first.past;
    for (let pages = 0; next && pages < 5; pages++) {
      const page = await read(next.next);
      expect(page.items.every((i) => i.ended! <= next!.from)).toBe(true);
      seen.push(...page.items);
      next = page.past;
    }
    expect([next, seen.length, new Set(seen.map((i) => i.key)).size]).toEqual([undefined, 1000, 1000]);
    expect((await t.json(`/api/v1/roadmap?query=${encodeURIComponent('workspace: author')}&past=yesterday`, { headers: me.headers })).status).toBe(400);
  });

  test('a document that only defines a kind is a kind, and one that draws a roadmap view is a roadmap', () => {
    const kindOnly = loadStored(WORK);
    expect(documentForm(kindOnly.model, kindOnly.document)).toBe('kind');
    const drawn = loadStored(`${WORK.replace('views: []\n', '')}views:\n  - { id: plan, kind: roadmap, title: Plan }\n`);
    expect(documentForm(drawn.model, drawn.document)).toBe('roadmap');
  });

  test('a roadmap view takes a query and no kind, and a saved query draws as a roadmap', async () => {
    const { t, me } = await seeded();
    const view = loadModelFromText('title: Plan\nviews:\n  - { id: plan, kind: roadmap, title: Plan, query: "workspace: author" }\n');
    expect(view.model?.views[0]).toMatchObject({ kind: 'roadmap', of: '', query: 'workspace: author' });
    expect(loadModelFromText('title: Plan\nviews:\n  - { id: plan, kind: roadmap, title: Plan }\n').diagnostics.map((d) => d.code)).toContain('roadmap-kind');
    await t.json('/api/v1/queries/open-work', { method: 'PUT', headers: me.headers, body: JSON.stringify({ name: 'Open work', query: 'state: open' }) });
    const r = (await t.json(`/api/v1/roadmap?query=${encodeURIComponent('saved: open-work')}`, { headers: me.headers })).body as { items: unknown[]; kind: { name: string } };
    expect(r.items.length).toBe(3);
  });
});
