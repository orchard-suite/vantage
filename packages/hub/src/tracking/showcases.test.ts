/** The Showcases list (VAN-3143): every showcase the reader may open, newest done first, in one workspace or in all, as a page and as text. */
import { describe, expect, test } from 'bun:test';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { View } from '../web/views.ts';
import { dayOf } from '../day.ts';
import { seeded } from '../jobs/fixture.ts';
import { readThing as read } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { linkCommits } from './commits.ts';
import { showcase } from './showcase.ts';
import { showcasesOf } from './showcases.ts';
import { attach, hold, move, put } from './write.ts';

const KINDS = 'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item, parts: [SW, PLAN] }\nviews: []\n';
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const SIDE = 'title: Side plan\nkind: { prefix: SIDE, name: Side plan, base: roadmap-item }\nviews: []\n';
const REPO = 'github.com/acme/shop';
const PAGE = '<!doctype html><title>Shipped</title><p>It shipped.</p>';

async function world() {
  const s = await seeded();
  const { t, ada } = s;
  const p = ada.principal;
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Back office', slug: 'back-office' }) })).status).toBe(201);
  for (const yaml of [WORK, KINDS]) expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/back-office/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: SIDE }) })).status).toBe(201);
  let n = 0;
  const key = (): string => `k${(n += 1)}`;
  /** A finished outcome with its page: reported done on `day`, or, with no day, shipped today by the proof of its one finished part. */
  const shipped = async (kind: 'PLAN' | 'SIDE', title: string, day: string | undefined, sentence: string): Promise<string> => {
    const item = (await put(t.ctx, p, { kind, title }, key())).key!;
    if (day) await move(t.ctx, p, item, { to: 'reported', note: 'done', on: day }, key());
    else {
      const part = (await put(t.ctx, p, { kind: 'SW', title: `Build: ${title}`, parent: item }, key())).key!;
      await move(t.ctx, p, part, { to: 'doing' }, key());
      await hold(t.ctx, p, part, 'me', key());
      await move(t.ctx, p, part, { to: 'done' }, key());
    }
    await attach(t.ctx, p, item, { name: 'showcase.html', contentType: 'text/html', body: new TextEncoder().encode(PAGE) }, key());
    await showcase(t.ctx, p, item, { file: 'showcase.html', sentence }, key());
    return item;
  };
  return { ...s, p, key, shipped };
}

describe('the Showcases list', () => {
  test('lists a workspace\'s showcases newest done first, each with its day, release, first sentence, and page; every workspace in one list; never one the reader may not open', async () => {
    const s = await world();
    const old = await s.shipped('PLAN', 'Prices answer fast', '2026-11-03', 'Prices now answer from a cache.');
    const mid = await s.shipped('PLAN', 'Orders print labels', '2026-11-20', 'Each order prints its own label.');
    const side = await s.shipped('SIDE', 'Invoices send themselves', '2026-11-25', 'Invoices go out the day an order ships.');
    const now = await s.shipped('PLAN', 'Carts keep their items', undefined, 'A cart keeps its items for a week.');
    await linkCommits(s.t.ctx, s.p.orgId, [{ repository: REPO, branch: 'main', head: 'a'.repeat(40), commits: [{ sha: 'a'.repeat(40), at: '2026-11-02T10:00:00Z', title: 'keep carts', files: [{ path: 'src/cart.ts' }], work: ['SW-1'], meets: [], release: { tag: 'v1.2.0', at: '2026-11-03T09:00:00Z' } }] }], new Date().toISOString());

    const shop = await showcasesOf(s.t.ctx, s.p, { workspace: 'shop-floor' });
    expect(shop.total).toBe(3);
    // The release is the newest one a piece's proof names.
    expect(shop.rows.map((r) => [r.key, r.done, r.release, r.sentence])).toEqual([
      [now, dayOf(), 'shop v1.2.0', 'A cart keeps its items for a week.'],
      [mid, '2026-11-20', null, 'Each order prints its own label.'],
      [old, '2026-11-03', null, 'Prices now answer from a cache.'],
    ]);
    expect(shop.rows[2]!.page).toMatch(new RegExp(`^/api/v1/items/${old}/files/[^/]+/view$`));
    expect(shop.rows[2]!.item).toBe(`/w/shop-floor/work/${old}`);

    // One list across every workspace the reader may open.
    expect((await showcasesOf(s.t.ctx, s.p)).rows.map((r) => [r.key, r.workspace])).toEqual([[now, 'shop-floor'], [side, 'back-office'], [mid, 'shop-floor'], [old, 'shop-floor']]);
    // A person granted one workspace sees only its showcases; one granted none sees none.
    expect((await showcasesOf(s.t.ctx, s.bob.principal)).rows.map((r) => r.key)).toEqual([now, mid, old]);
    expect((await showcasesOf(s.t.ctx, s.cy.principal)).total).toBe(0);
    // The list pages.
    expect((await showcasesOf(s.t.ctx, s.p, { limit: 1, offset: 1 })).rows.map((r) => r.key)).toEqual([side]);
  });

  test('reads as text for an agent, and draws as a page of the workspace and of the hub', async () => {
    const s = await world();
    const old = await s.shipped('PLAN', 'Prices answer fast', '2026-11-03', 'Prices now answer from a cache.');
    const side = await s.shipped('SIDE', 'Invoices send themselves', '2026-11-25', 'Invoices go out the day an order ships.');

    const text = (await read(s.t.ctx, s.p, parseAddress('showcases/shop-floor'))).text.split('\n');
    expect(text[0]).toBe('showcases in shop-floor: 1, newest first');
    expect(text[1]).toStartWith(`2026-11-03  ${old}  Prices answer fast  Prices now answer from a cache.  ${s.t.ctx.config.PUBLIC_URL}/api/v1/items/${old}/files/`);
    const all = (await read(s.t.ctx, s.p, parseAddress('showcases'))).text.split('\n');
    expect(all[0]).toBe('showcases: 2, newest first');
    expect(all[1]).toStartWith(`2026-11-25  ${side}  Invoices send themselves  back-office  `);
    expect((await read(s.t.ctx, s.cy.principal, parseAddress('showcases'))).text).toStartWith('showcases: 0.');

    const page = async (path: string): Promise<Extract<View, { kind: 'showcases' }>> => {
      const r = await s.t.json(path, { headers: { ...s.ada.headers, [PAGE_HEADER]: '1' } });
      expect(r.status).toBe(200);
      const view = (r.body as { view: View }).view;
      if (view.kind !== 'showcases') throw new Error(`drew ${view.kind}`);
      return view;
    };
    const space = await page('/w/shop-floor/showcases');
    expect([space.space?.slug, space.total, space.rows.map((r) => [r.key, r.date, r.space])]).toEqual(['shop-floor', 1, [[old, '2026-11-03', undefined]]]);
    const hub = await page('/showcases');
    expect([hub.space, hub.rows.map((r) => [r.key, r.space])]).toEqual([undefined, [[side, 'Back office'], [old, 'Shop floor']]]);
  });
});
