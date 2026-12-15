import { describe, expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { loadStored } from '../documents/model.ts';
import { agent } from '../mcp/testing.ts';
import { pageModel, spaceSettings, testApp, workPage } from '../testing.ts';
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

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const hub = await agent(t, me.headers);
  await hub.call('vantage_write', { writes: [{ address: '~/outcomes', text: OUTCOMES }, { address: '~/shop-work', text: WORK }] });
  await hub.call('vantage_write', { writes: [{ address: 'OUT', text: '---\ntitle: Shoppers check out fast\n---\n\nBody.\n' }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Cache the price list\nparent: AUTH-1\n---\n\nBody.\n' }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Fix the footer\n---\n\nBody.\n' }] });
  const page = async (path: string): Promise<string> => (await t.app.request(path, { headers: me.headers })).text();
  return { t, me, hub, page };
}

describe("a workspace's roadmap", () => {
  test('is drawn across all its kinds, levels joined by part-of, from any query', async () => {
    const { t, me } = await seeded();
    const r = (await t.json(`/api/v1/roadmap?query=${encodeURIComponent('workspace: author parent: none')}`, { headers: me.headers })).body as { items: { key: string; partList?: { key: string }[] }[]; lanes: { id: string }[] };
    expect(r.items.map((i) => i.key).sort()).toEqual(['AUTH-1', 'AUTH-3']);
    expect(r.items.find((i) => i.key === 'AUTH-1')?.partList?.map((x) => x.key)).toEqual(['AUTH-2']);
    expect(r.lanes.map((l) => l.id)).toEqual(['not-started', 'in-progress', 'done', 'parked']);
    const stranger = await t.bearer('stranger');
    expect(((await t.json(`/api/v1/roadmap?query=${encodeURIComponent('workspace: author')}`, { headers: stranger.headers })).body['items'] as unknown[]).length).toBe(0);
  });

  test('opens the Work tab with no document made, and a kind still opens on its own', async () => {
    const { t, me } = await seeded();
    const work = async (path: string) => (await workPage(t, path, me.headers)).list;
    const titles = async (path: string) => ((await work(path))?.source.rows ?? []).map((r) => r.title);
    // All of a space's work opens on Focus; its tree of outcomes and their parts is a tab away.
    expect((await work('/w/author?tab=work'))?.display.view).toBe('focus');
    const all = await work('/w/author?tab=work&view=tree');
    expect(all?.source.rows.map((r) => r.title)).toContain('Shoppers check out fast');
    // All of a space's work draws no timeline: its roadmap kinds do (VAN-3125). A link to one opens the default.
    const asked = await work('/w/author?tab=work&view=timeline');
    expect(asked?.display.view).toBe('focus');
    expect(asked?.source.mount?.timeline).toBeUndefined();
    const list = await titles('/w/author?tab=work&look=list');
    expect(list).toContain('Shoppers check out fast');
    expect(list).not.toContain('Cache the price list');
    expect(await titles('/w/author?tab=work&kind=SW&look=list')).toContain('Cache the price list');
  });

  test("lists a kind's definition under Settings, with its flow, never among the documents", async () => {
    const { t, me, page } = await seeded();
    const kinds = (await spaceSettings(t, 'author', me.headers)).kinds?.list ?? [];
    expect(kinds.map((k) => k.flow)).toContain('/w/author/flow/shop-work');
    const docs = await page('/w/author');
    expect(docs).not.toContain('Roadmaps and work');
    expect(docs).not.toContain('href="/w/author/shop-work"');
    const kindOnly = loadStored(WORK);
    expect(documentForm(kindOnly.model, kindOnly.document)).toBe('kind');
    const drawn = loadStored(`${WORK.replace('views: []\n', '')}views:\n  - { id: plan, kind: roadmap, title: Plan }\n`);
    expect(documentForm(drawn.model, drawn.document)).toBe('roadmap');
  });

  test('a roadmap view takes a query and no kind, and a saved query shows as a board', async () => {
    const { t, me, page } = await seeded();
    const view = loadModelFromText('title: Plan\nviews:\n  - { id: plan, kind: roadmap, title: Plan, query: "workspace: author" }\n');
    expect(view.model?.views[0]).toMatchObject({ kind: 'roadmap', of: '', query: 'workspace: author' });
    expect(loadModelFromText('title: Plan\nviews:\n  - { id: plan, kind: roadmap, title: Plan }\n').diagnostics.map((d) => d.code)).toContain('roadmap-kind');
    await t.json('/api/v1/queries/open-work', { method: 'PUT', headers: me.headers, body: JSON.stringify({ name: 'Open work', query: 'state: open' }) });
    const board = (await pageModel(t, '/queries/open-work', me.headers, 'query')).view;
    expect([board.look, board.mount.query['query']]).toEqual(['roadmap', 'saved: open-work']);
    const r = (await t.json(`/api/v1/roadmap?query=${encodeURIComponent('saved: open-work')}`, { headers: me.headers })).body as { items: unknown[]; kind: { name: string } };
    expect(r.items.length).toBe(3);
  });
});
