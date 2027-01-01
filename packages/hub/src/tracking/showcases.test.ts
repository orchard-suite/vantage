/** The Showcases list (VAN-3143): every showcase the reader may open, newest done first, in one workspace or in all, as a page and as text. */
import { describe, expect, test } from 'bun:test';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { View } from '../web/views.ts';
import { calendarDay, dayOf } from '../day.ts';
import { seeded } from '../jobs/fixture.ts';
import { readThing as read } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { linkCommits } from './commits.ts';
import { showcase } from './showcase.ts';
import { showcaseNow } from './showcase-rules.ts';
import { askedOf, showcasesOf } from './showcases.ts';
import { attach, hold, move, put } from './write.ts';
import { runAction } from '../mcp/item-tools.ts';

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
  test('lists a space\'s showcases newest done first, each with its day, release, first sentence, and page; every space in one list; never one the reader may not open', async () => {
    const s = await world();
    const old = await s.shipped('PLAN', 'Prices answer fast', '2026-11-03', 'Prices now answer from a cache.');
    const mid = await s.shipped('PLAN', 'Orders print labels', '2026-11-20', 'Each order prints its own label.');
    const side = await s.shipped('SIDE', 'Invoices send themselves', '2026-11-25', 'Invoices go out the day an order ships.');
    const now = await s.shipped('PLAN', 'Carts keep their items', undefined, 'A cart keeps its items for a week.');
    await linkCommits(s.t.ctx, s.p.orgId, [{ repository: REPO, branch: 'main', head: 'a'.repeat(40), commits: [{ sha: 'a'.repeat(40), at: '2026-11-02T10:00:00Z', title: 'keep carts', files: [{ path: 'src/cart.ts' }], work: ['SW-4'], meets: [], release: { tag: 'v1.2.0', at: '2026-11-03T09:00:00Z' } }] }], new Date().toISOString());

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

  test('reads as text for an agent, and draws as a page of the space and of the hub', async () => {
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

  test('a showcase opens inside Vantage, from its row, its item\'s file, and its item\'s button, and downloads from there', async () => {
    const s = await world();
    const old = await s.shipped('PLAN', 'Prices answer fast', '2026-11-03', 'Prices now answer from a cache.');
    const plain = (await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'No page yet' }, s.key())).key!;
    const draw = async (path: string, who = s.ada.headers): Promise<{ status: number; view?: View; actions?: { href: string }[]; location?: string | null }> => {
      const r = await s.t.app.request(path, { headers: { ...who, [PAGE_HEADER]: '1' }, redirect: 'manual' });
      if (r.status !== 200) return { status: r.status, location: r.headers.get('location') };
      const body = (await r.json()) as { view: View; actions?: { href: string }[] };
      return { status: 200, view: body.view, ...(body.actions ? { actions: body.actions } : {}) };
    };

    // The list's row opens it in Vantage.
    const list = (await draw('/w/shop-floor/showcases')).view;
    if (list?.kind !== 'showcases') throw new Error('no list');
    expect(list.rows.map((r) => r.href)).toEqual([`/w/shop-floor/showcases/${old}`]);

    // Its page: what it is about, the page in a frame, and its file to download.
    const one = (await draw(`/w/shop-floor/showcases/${old}`)).view;
    if (one?.kind !== 'showcase') throw new Error(`drew ${one?.kind}`);
    expect([one.key, one.title, one.day, one.edition, one.by, one.item, one.list]).toEqual([old, 'Prices answer fast', calendarDay('2026-11-03'), 1, 'person', `/w/shop-floor/work/${old}`, '/w/shop-floor/showcases']);
    expect(one.frame).toMatch(new RegExp(`^/api/v1/items/${old}/files/[^/]+/view$`));
    expect(one.file).toBe(one.frame.replace(/\/view$/, ''));
    const file = await s.t.app.request(one.file, { headers: s.ada.headers });
    expect([file.status, file.headers.get('content-disposition')]).toEqual([200, 'attachment; filename="showcase.html"']);

    // On the item, its file and its button open the same page.
    const item = await draw(`/w/shop-floor/work/${old}`);
    if (item.view?.kind !== 'item') throw new Error('no item');
    expect(item.view.item.files.map((f) => [f.name, f.href])).toEqual([['showcase.html', `/w/shop-floor/showcases/${old}`]]);
    expect(item.actions?.map((a) => a.href)).toEqual([`/w/shop-floor/showcases/${old}`]);

    // An item with no page sends the reader to the item.
    expect(await draw(`/w/shop-floor/showcases/${plain}`)).toEqual({ status: 302, location: `/w/shop-floor/work/${plain}` });
  });

  test('a piece of an epic a person marked is owed its own page, and is listed until it has one; an ask taken back puts back a page a person removed as removed', async () => {
    const s = await world();
    const epic = (await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Labels print' }, s.key())).key!;
    const part = (await put(s.t.ctx, s.p, { kind: 'SW', title: 'Pick a printer', parent: epic }, s.key())).key!;
    await showcase(s.t.ctx, s.p, part, { ask: 'store managers' }, s.key());
    await move(s.t.ctx, s.p, part, { to: 'doing' }, s.key());
    await hold(s.t.ctx, s.p, part, 'me', s.key());
    await move(s.t.ctx, s.p, part, { to: 'done' }, s.key());
    const id = async (k: string): Promise<string> => (await s.t.ctx.db.query<{ id: string }>('select id from items where key = $1', [k]))[0]!.id;
    expect((await showcaseNow(s.t.ctx.db, await id(part))).due).toBe(true);
    expect((await askedOf(s.t.ctx, s.p, 'shop-floor')).map((r) => [r.key, r.audience])).toEqual([[part, 'store managers']]);
    expect(await askedOf(s.t.ctx, s.cy.principal)).toEqual([]);
    await attach(s.t.ctx, s.p, part, { name: 'showcase.html', contentType: 'text/html', body: new TextEncoder().encode(PAGE) }, s.key());
    await showcase(s.t.ctx, s.p, part, { file: 'showcase.html', sentence: 'You pick a printer.' }, s.key());
    expect([await askedOf(s.t.ctx, s.p), (await showcaseNow(s.t.ctx.db, await id(part))).due]).toEqual([[], false]);

    await showcase(s.t.ctx, s.p, part, { remove: true }, s.key());
    await showcase(s.t.ctx, s.p, part, { ask: '' }, s.key());
    await showcase(s.t.ctx, s.p, part, { unask: true }, s.key());
    expect((await s.t.ctx.db.query<{ showcase: unknown }>('select showcase from items where key = $1', [part]))[0]!.showcase).toMatchObject({ verdict: 'none', removed: true });
    expect((await showcaseNow(s.t.ctx.db, await id(part))).due).toBe(false);
  });

  test('a page an agent attaches by its file, with no type given, is HTML and becomes the showcase', async () => {
    const s = await world();
    const item = (await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Labels print' }, s.key())).key!;
    await move(s.t.ctx, s.p, item, { to: 'reported', note: 'done', on: '2026-11-20' }, s.key());
    await runAction(s.t.ctx, s.p, { item, attach: { name: 'page.html', data: Buffer.from(PAGE).toString('base64') } });
    expect((await s.t.ctx.db.query<{ content_type: string }>("select content_type from item_files where name = 'page.html'"))[0]!.content_type).toBe('text/html');
    expect((await showcase(s.t.ctx, s.p, item, { file: 'page.html', sentence: 'Each order prints its own label.' }, s.key())).line).toContain('showcase');
  });
});
