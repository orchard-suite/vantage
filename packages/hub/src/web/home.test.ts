import { describe, expect, test } from 'bun:test';
import { pageModel, testApp, SAMPLE_YAML } from '../testing.ts';
import { familyFor, initials } from './people-faces.ts';

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  return { t, me, ws };
}

describe('home page', () => {
  test('a reader with nothing yet meets the Welcome, then an empty Desk once they skip it', async () => {
    const t = await testApp();
    const me = await t.bearer('newcomer');
    const first = await pageModel(t, '/', me.headers, 'welcome');
    expect(first.title).toBe('Welcome');
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'welcome.seen': true }) });
    const start = await pageModel(t, '/', me.headers, 'start');
    expect(start.place).toEqual({ kind: 'home' });
    expect(start.actions?.map((a) => a.act)).toEqual(['create:project']);
  });

  test('a phone gets the bottom bar on a page the hub draws: Desk, Floor, Create, the Spaces sheet, and Search', async () => {
    const { t, me } = await seeded();
    const html = await (await t.app.request('/settings', { headers: me.headers })).text();
    const bar = html.slice(html.indexOf('<nav class="tabbar"'), html.indexOf('</nav>', html.indexOf('<nav class="tabbar"')));
    expect(bar).toContain('<span>Desk</span>');
    expect(bar).toContain('<span>Floor</span>');
    expect(bar).toContain('class="tb-create" data-create aria-label="Create"');
    expect(bar).toContain('data-panel-toggle aria-controls="spaces"');
    expect(bar).toContain('href="/search"');
    expect(html).toContain('id="spaces"');
  });

  test('names keep their initials and color', () => {
    expect(initials('Ada Example')).toBe('AE');
    expect(initials('local-developer')).toBe('LD');
    expect(initials('fay')).toBe('FA');
    expect(familyFor('platform')).toBe(familyFor('platform'));
    expect(familyFor('platform')).not.toBe('red');
  });
});
