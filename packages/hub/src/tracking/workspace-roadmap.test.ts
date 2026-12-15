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
    expect(r.lanes.map((l) => l.id)).toEqual(['not-started', 'in-progress', 'done', 'parked']);
    const stranger = await t.bearer('stranger');
    expect(((await t.json(`/api/v1/roadmap?query=${encodeURIComponent('workspace: author')}`, { headers: stranger.headers })).body['items'] as unknown[]).length).toBe(0);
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
