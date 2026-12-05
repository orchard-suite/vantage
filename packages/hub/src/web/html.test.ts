import { describe, expect, test } from 'bun:test';
import { updatedLabel } from '../day.ts';
import { pageModel, testApp } from '../testing.ts';


describe('hub pages', () => {
  test('updated reads relative while recent and as a date after two weeks', () => {
    const now = Date.parse('2026-10-28T12:00:00Z');
    expect(updatedLabel(new Date(now - 30_000), now)).toBe('Updated just now');
    expect(updatedLabel(new Date(now - 3 * 3_600_000), now)).toBe('Updated 3h ago');
    expect(updatedLabel(new Date('2026-09-01T00:00:00Z'), now)).toBe('Updated 2026-09-01');
  });

  test('fonts and brand files are public and cached; /kit needs a signed in reader', async () => {
    const t = await testApp();
    const font = await t.app.request('/assets/fonts/JetBrainsMono-Variable.woff2');
    expect(font.status).toBe(200);
    expect(font.headers.get('content-type')).toBe('font/woff2');
    expect(font.headers.get('cache-control')).toContain('max-age');
    expect((await t.app.request('/assets/fonts/Inter-Regular.ttf')).status).toBe(404);
    expect((await t.app.request('/assets/brand/vantage-lockup-color-paper.svg')).headers.get('content-type')).toBe('image/svg+xml');
    expect((await t.app.request('/kit')).status).toBe(401);
    const me = await t.bearer('reader');
    expect((await pageModel(t, '/kit', me.headers, 'kit')).title).toBe('Interface kit');
  });

  test('a page is asked for again on every visit, so a release reaches an open tab', async () => {
    const t = await testApp();
    const me = await t.bearer('reader');
    const kit = await t.app.request('/kit', { headers: me.headers });
    expect(kit.headers.get('cache-control')).toBe('no-cache');
    const font = await t.app.request('/assets/fonts/JetBrainsMono-Variable.woff2');
    expect(font.headers.get('cache-control')).not.toBe('no-cache');
  });
});


describe('tokens and connections', () => {
  test('lists the reader\'s live tokens, never their secret, and shows the sign-in ID in full', async () => {
    const t = await testApp();
    const me = await t.bearer('reader-subject-0123456789');
    const made = await t.json('/api/v1/tokens', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Claude Code on my laptop' }) });
    const gone = await t.json('/api/v1/tokens', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Old script' }) });
    await t.app.request(`/api/v1/tokens/${String(gone.body['id'])}`, { method: 'DELETE', headers: me.headers });
    const page = await pageModel(t, '/settings/tokens', me.headers, 'tokens');
    const names = page.view.tokens.map((x) => x.name);
    expect(names).toContain('Claude Code on my laptop');
    expect(names).not.toContain('Old script');
    expect(JSON.stringify(page)).not.toContain(String(made.body['token']));
    expect(page.view.subject).toBe('reader-subject-0123456789');
    expect(page.settings?.on).toEqual({ account: 'tokens' });
    expect((await t.app.request('/settings/tokens')).status).toBe(401);
  });

  test('the Floor and Analytics are places the frame lights', async () => {
    const t = await testApp();
    const me = await t.bearer('reader');
    const old = await t.app.request('/runs/~', { headers: me.headers });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/floor']);
    expect((await pageModel(t, '/floor', me.headers, 'floor')).place).toEqual({ kind: 'runs' });
    expect((await pageModel(t, '/analytics/~', me.headers, 'analytics')).place).toEqual({ kind: 'analytics' });
  });

});
