/** A person's preferences: defaults, a checked write, refusals, and the frame reading them. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { createToken } from '../auth/tokens.ts';
import { readPrefs } from './repo.ts';
import { defaultPrefs } from './model.ts';
import { mineAt } from './display.ts';

describe('preferences', () => {
  test('answer every name at its default until the person sets one, and keep what they set', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    expect((await t.json('/api/v1/me/prefs', { headers: me.headers })).body['prefs']).toEqual({ ...defaultPrefs(), 'spaces.open': true });
    const put = await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'spaces.open': false }) });
    expect(put.status).toBe(200);
    expect(put.body['prefs']).toEqual({ ...defaultPrefs(), 'spaces.open': false });
    expect(await readPrefs(t.ctx.db, me.principal.userId)).toEqual({ ...defaultPrefs(), 'spaces.open': false });
    // A second person keeps their own.
    const other = await t.bearer('sam');
    expect((await t.json('/api/v1/me/prefs', { headers: other.headers })).body['prefs']).toEqual({ ...defaultPrefs(), 'spaces.open': true });
  });

  test('refuse a name the hub does not know and a value of the wrong shape, and change nothing', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    expect((await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'spaces.width': 300 }) })).status).toBe(400);
    expect((await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'spaces.open': 'yes' }) })).status).toBe(400);
    expect(await readPrefs(t.ctx.db, me.principal.userId)).toEqual({ ...defaultPrefs(), 'spaces.open': true });
  });

  test('a stored value that no longer fits its schema reads as the default', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    await t.ctx.db.query("insert into person_prefs (user_id, name, value) values ($1, 'spaces.open', '\"wide\"'), ($1, 'gone.name', 'true')", [me.principal.userId]);
    expect(await readPrefs(t.ctx.db, me.principal.userId)).toEqual({ ...defaultPrefs(), 'spaces.open': true });
  });

  test('only a person has preferences: an automation token is refused', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const { plaintext } = await createToken(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, kind: 'automation', name: 'robot', scope: { reach: 'maker', role: 'author' } });
    const r = await t.json('/api/v1/me/prefs', { method: 'PUT', headers: { authorization: `Bearer ${plaintext}` }, body: JSON.stringify({ 'spaces.open': false }) });
    expect(r.status).toBe(403);
  });

  test('the frame draws the Spaces panel open or folded as the person left it', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    expect(await (await t.app.request('/settings', { headers: me.headers })).text()).toContain('<div class="shell panel-open">');
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'spaces.open': false }) });
    const html = await (await t.app.request('/settings', { headers: me.headers })).text();
    expect(html).toContain('<div class="shell">');
    expect(html).toContain('data-panel-toggle aria-controls="spaces" aria-pressed="false"');
  });

  test('a display is kept per view and place, and a value of the wrong shape or place is refused', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const put = (body: unknown) => t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify(body) });
    expect((await put({ 'display.view': { 'beacon/BCN': 'board' }, 'display.board': { 'beacon/BCN': { group: 'owner', props: ['size'], density: 'compact' } } })).status).toBe(200);
    expect((await put({ 'display.board': { 'not a place': { group: 'owner' } } })).status).toBe(400);
    expect((await put({ 'display.table': { 'beacon/*': { density: 'roomy' } } })).status).toBe(400);
    const prefs = await readPrefs(t.ctx.db, me.principal.userId);
    expect(mineAt(prefs, 'beacon/BCN')).toEqual({ view: 'board', views: { board: { group: 'owner', props: ['size'], density: 'compact' } } });
    expect(mineAt(prefs, 'beacon/*')).toEqual({});
  });
});
