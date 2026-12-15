/** Hub pages: fonts are public and cached, a page needs a signed-in reader and is asked for again on every visit, and a token's secret never shows. */
import { describe, expect, test } from 'bun:test';
import { bare, pageModel } from '../testing.ts';

describe('hub pages', () => {
  test('fonts are public and cached; a page needs a signed-in reader and is asked for again on every visit, so a release reaches an open tab', async () => {
    const t = await bare();
    const font = await t.app.request('/assets/fonts/JetBrainsMono-Variable.woff2');
    expect([font.status, font.headers.get('content-type')]).toEqual([200, 'font/woff2']);
    expect(font.headers.get('cache-control')).toContain('max-age');
    expect((await t.app.request('/assets/fonts/Inter-Regular.ttf')).status).toBe(404);
    expect((await t.app.request('/kit')).status).toBe(401);
    const me = await t.bearer('ada');
    expect((await t.app.request('/kit', { headers: me.headers })).headers.get('cache-control')).toBe('no-cache');
  });

  test("the tokens page lists the reader's live tokens, never their secret", async () => {
    const t = await bare();
    const me = await t.bearer('ada');
    const made = await t.json('/api/v1/tokens', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Claude Code on my laptop' }) });
    const gone = await t.json('/api/v1/tokens', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Old script' }) });
    await t.app.request(`/api/v1/tokens/${String(gone.body['id'])}`, { method: 'DELETE', headers: me.headers });
    const page = await pageModel(t, '/settings/tokens', me.headers, 'tokens');
    expect(page.view.tokens.map((x) => x.name)).toContain('Claude Code on my laptop');
    expect(page.view.tokens.map((x) => x.name)).not.toContain('Old script');
    expect(JSON.stringify(page)).not.toContain(String(made.body['token']));
    expect((await t.app.request('/settings/tokens')).status).toBe(401);
  });
});
