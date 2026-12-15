/** The Work tab's display (VAN-5017): an author sets the default for everyone, a viewer may not, and a reader's own wins over it. */
import { describe, expect, test } from 'bun:test';
import { bare, workPage } from '../testing.ts';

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
    expect((await share(grace, 'SHOP', { view: 'table', display: { order: 'updated' } })).status).toBe(403);
    expect((await share(ada, 'NOPE', { view: 'table', display: {} })).status).toBe(400);
    expect((await share(ada, 'SHOP', { view: 'table', display: { order: 'updated' } })).status).toBe(200);
    const view = async () => (await workPage(t, `/w/${ws}?tab=work&kind=SHOP`, grace.headers)).list?.display;
    expect(await view()).toMatchObject({ view: 'table', order: 'updated' });
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: grace.headers, body: JSON.stringify({ 'display.view': { [`${ws}/shop-kind`]: 'list' } }) });
    expect((await view())?.view).toBe('list');
  });
});
