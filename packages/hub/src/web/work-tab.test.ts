/** The Work tab's chips, views, ages, and groupings (VAN-5044). */
import { describe, expect, test } from 'bun:test';
import { testApp, workPage } from '../testing.ts';
import { queryPieces } from './work-bulk.ts';
import { ageCell, itemGroupings, type ItemRow } from './work-source.ts';

const KIND = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, labels: [{ name: size, type: choice, choices: [S, M, L] }, { name: area, type: text }] }\nviews: []\n';

describe('the filter chips', () => {
  test('a query splits into one chip per clause, word, group, and order, each written back as text', () => {
    expect(queryPieces('state: doing -owner: me basket (label: size=S or label: size=M) sort: -age').map((p) => [p.field, p.value, p.not, p.text])).toEqual([
      ['state', 'doing', undefined, 'state: doing'],
      ['owner', 'me', true, '-owner: me'],
      [undefined, 'basket', undefined, 'basket'],
      [undefined, '(label: size=S or label: size=M)', undefined, '(label: size=S or label: size=M)'],
      ['sort', '-age', undefined, 'sort: -age'],
    ]);
  });

  test('a query that does not parse, or carries a change, stays one chip as typed', () => {
    expect(queryPieces('colour: red').length).toBe(1);
    expect(queryPieces('state: (doing').map((p) => p.text)).toEqual(['state: (doing']);
    expect(queryPieces('kind: SW | move: done').map((p) => p.text)).toEqual(['kind: SW | move: done']);
    expect(queryPieces('  ')).toEqual([]);
  });
});

describe('the age of a row', () => {
  test('says the days since it moved, and marks an open item late past a week', () => {
    expect(ageCell('2026-12-10', 'in-progress', '2026-12-10')).toMatchObject({ text: 'today' });
    expect(ageCell('2026-12-03', 'in-progress', '2026-12-10')).toMatchObject({ text: '7d' });
    expect(ageCell('2026-12-03', 'in-progress', '2026-12-10')).not.toHaveProperty('tone');
    expect(ageCell('2026-11-30', 'not-started', '2026-12-10')).toMatchObject({ text: '10d', tone: 'late' });
    expect(ageCell('2026-11-30', 'done', '2026-12-10')).not.toHaveProperty('tone');
    expect(ageCell(undefined, 'done', '2026-12-10')).toBeUndefined();
  });
});

describe('grouping', () => {
  test('groups all of a space\'s work by parent, with a group for none', () => {
    const row = (key: string, area: string | undefined, parent?: string): ItemRow => ({ key, labels: area ? { area } : {}, holders: [], columns: parent ? { parent } : {} }) as unknown as ItemRow;
    const g = itemGroupings(undefined, [row('SHOP-1', 'web', 'SHOP-9'), row('SHOP-2', 'api'), row('SHOP-3', undefined)], {});
    expect(g.map((x) => x.id)).toContain('parent');
    expect(g.find((x) => x.id === 'parent')?.groups.map((x) => x.text)).toEqual(['SHOP-9', 'No parent']);
  });
});

describe('the views', () => {
  test('the tab counts the views it keeps, lists saved views, and shares one only for a person who writes the space', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const sam = await t.bearer('sam');
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string };
    await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: sam.principal.userId }) });
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop kind', yaml: KIND }) });
    for (const title of ['Checkout is fast', 'Refunds settle the same day', 'Receipts by mail']) await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title, labels: { area: 'web' } }) });
    await t.json('/api/v1/items/SHOP-1/move', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ to: 'doing' }) });
    const page = (who: { headers: Record<string, string> }, q = '') => workPage(t, `/w/${ws.slug}?tab=work&kind=SHOP&view=list${q}`, who.headers);

    const v = (await page(ada)).views;
    expect(v.built.map((b) => [b.text, b.n, b.on])).toEqual([
      ['Moving now', 1, false],
      ['Next, in order', 2, false],
      ['Mine', undefined, false],
      ['Everything', 3, true],
    ]);
    expect(v.save).toBeUndefined();
    const narrowed = await page(ada, `&query=${encodeURIComponent('label: area=web')}`);
    expect(narrowed.views.save).toEqual({ query: 'label: area=web', space: { slug: ws.slug, name: 'Shop' } });
    expect((await page(sam, `&query=${encodeURIComponent('label: area=web')}`)).views.save).toEqual({ query: 'label: area=web' });

    const put = (who: { headers: Record<string, string> }, slug: string, body: unknown) => t.json(`/api/v1/queries/${slug}`, { method: 'PUT', headers: who.headers, body: JSON.stringify(body) });
    expect((await put(sam, 'sams-web', { name: 'Web', query: 'label: area=web', space: ws.slug })).status).toBe(403);
    expect((await put(sam, 'sams-own', { name: 'Mine to see', query: 'label: area=web' })).status).toBe(201);
    expect((await put(ada, 'web-work', { name: 'Web work', query: 'label: area=web', space: ws.slug })).status).toBe(201);
    expect((await page(sam)).views.saved.map((s) => [s.text, s.shared])).toEqual([
      ['Mine to see', undefined],
      ['Web work', true],
    ]);
    expect((await page(ada)).views.saved.map((s) => s.text)).toEqual(['Web work']);
    const open = await page(ada, `&query=${encodeURIComponent('saved: web-work')}`);
    expect(open.views.saved.find((s) => s.text === 'Web work')?.on).toBe(true);
    expect(open.views.save).toBeUndefined();
    // A label with no fixed choices groups by the values the rows hold.
    expect(open.list?.source.groupings.find((g) => g.id === 'l-area')?.groups.map((g) => g.text)).toEqual(['web', 'No area']);
    expect(open.list?.source.options.groups.map((g) => g.id)).toEqual(expect.arrayContaining(['state', 'owner', 'holder', 'l-size', 'l-area', 'parent', 'none']));
    const ages = open.list?.source.rows.map((r) => r.cells['age']);
    expect(ages?.every((c) => c?.kind === 'text' && c.text === 'today')).toBe(true);
  });
});
