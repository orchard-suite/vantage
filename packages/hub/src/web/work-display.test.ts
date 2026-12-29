/** The Work tab's display (VAN-5017): an author sets the default for everyone, a viewer may not, and a reader's own wins over it. */
import { describe, expect, test } from 'bun:test';
import { bare, pageModel, workPage } from '../testing.ts';
import { PAGE_HEADER } from './app-paths.ts';

const KIND = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item }\nviews: []\n';

describe('the work display', () => {
  test("only an author sets a space's default display; a reader's own still wins", async () => {
    const t = await bare();
    const ada = await t.bearer('ada');
    const grace = await t.bearer('grace');
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body['slug'] as string;
    await t.json(`/api/v1/workspaces/${ws}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: grace.principal.userId }) });
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop kind', yaml: KIND }) })).status).toBe(201);
    const share = (who: { headers: Record<string, string> }, list: string, body: unknown) => t.json(`/api/v1/workspaces/${ws}/displays/${list}`, { method: 'PUT', headers: who.headers, body: JSON.stringify(body) });
    expect((await share(grace, 'SHOP', { view: 'board', display: { order: 'updated' } })).status).toBe(403);
    expect((await share(ada, 'NOPE', { view: 'board', display: {} })).status).toBe(400);
    expect((await share(ada, 'SHOP', { view: 'board', display: { order: 'updated' } })).status).toBe(200);
    const order = async () => (await workPage(t, `/w/${ws}?tab=work&view=board&kind=SHOP`, grace.headers)).list?.display.order;
    const prefer = (prefs: unknown) => t.json('/api/v1/me/prefs', { method: 'PUT', headers: grace.headers, body: JSON.stringify(prefs) });
    expect(await order()).toBe('updated');
    await prefer({ 'display.board': { [`${ws}/shop-kind`]: { order: 'created' } } });
    expect(await order()).toBe('created');
    // The space's Work opens on the board where its author says so, and on the list for a reader who last had that open.
    const opens = async (at = '') => ((await t.json(`/w/${ws}?tab=work${at}`, { headers: { ...grace.headers, [PAGE_HEADER]: '1' } })).body['view'] as { kind: string }).kind;
    expect(await opens()).toBe('space-work');
    expect((await share(ada, 'all', { view: 'board', display: {} })).status).toBe(200);
    expect(await opens()).toBe('work');
    // The Lineup is the list in its order, so its link opens it from the board too.
    expect(await opens('&sort=lineup')).toBe('space-work');
    await prefer({ 'display.view': { [`${ws}/*`]: 'list' } });
    expect(await opens()).toBe('space-work');
  });

  test("a space's list lists its work, each part with its epic, and never an epic as a row", async () => {
    const t = await bare();
    const ada = await t.bearer('ada');
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body['slug'] as string;
    const kind = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, parts: [SHOP] }\nviews: []\n';
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop kind', yaml: kind }) })).status).toBe(201);
    const file = async (title: string, parent?: string): Promise<string> => (await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': title }, body: JSON.stringify({ kind: 'SHOP', title, ...(parent ? { parent } : {}) }) })).body['key'] as string;
    const epic = await file('Checkout');
    await file('Price the basket', epic);
    await file('Fix the receipt');
    const page = (await pageModel(t, `/w/${ws}?tab=work`, ada.headers, 'space-work')).view.page;
    expect((page.work?.rows ?? []).map((r) => [r.title, r.epic]).sort()).toEqual([['Fix the receipt', undefined], ['Price the basket', epic]]);
  });
});
