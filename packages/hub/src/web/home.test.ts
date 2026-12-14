import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';

describe('home page', () => {
  test('a reader with nothing yet meets the Welcome, then an empty Inbox once they skip it', async () => {
    const t = await testApp();
    const me = await t.bearer('newcomer');
    const first = await pageModel(t, '/', me.headers, 'welcome');
    expect(first.title).toBe('Welcome');
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'welcome.seen': true }) });
    const start = await pageModel(t, '/', me.headers, 'start');
    expect(start.place).toEqual({ kind: 'home' });
    expect(start.actions?.map((a) => a.act)).toEqual(['create:project']);
  });
});
