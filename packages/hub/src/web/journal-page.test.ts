import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { dayOf } from '../day.ts';
import { EMPTY_REVISION } from '../journal/store.ts';

const DAY = '2026-11-30';

describe('the Journal tab', () => {
  test('opens on today, writes by hand, marks written days, compares, and rolls back as a new version', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const page = async (q: string): Promise<string> => (await t.app.request(`/w/${ws}?tab=journal${q}`, { headers: me.headers })).text();

    const today = await page('');
    expect(today).toMatch(/\?tab=journal" aria-current="page"><svg[^>]*>.*?<\/svg><span class="t">Journal<\/span>/);
    expect(today).toContain(`/journal/${dayOf()}" data-revision="${EMPTY_REVISION}"`);
    expect(today).toContain('<span class="pill">Today</span>');
    expect(today).toContain('Nothing written on this day yet.');
    expect(today).toContain('id="jr-text"');

    const api = `/api/v1/workspaces/${ws}/journal/${DAY}`;
    const one = await t.json(api, { method: 'PUT', headers: me.headers, body: JSON.stringify({ text: '# Monday\n\nFirst.\n' }) });
    expect(one.status).toBe(200);
    const two = await t.json(api, { method: 'PUT', headers: me.headers, body: JSON.stringify({ text: '# Monday\n\nSecond.\n', revision: one.body['revision'] }) });
    expect(two.status).toBe(200);
    // A save against the first revision finds the day moved and changes nothing.
    const stale = await t.json(api, { method: 'PUT', headers: me.headers, body: JSON.stringify({ text: 'lost', revision: one.body['revision'] }) });
    expect(stale.status).toBe(409);
    expect(stale.body['text']).toBe('# Monday\n\nSecond.\n');

    const day = await page(`&day=${DAY}`);
    expect(day).toContain('Monday, November 30, 2026');
    expect(day).toContain('Second.');
    expect(day).toContain(`href="/w/${ws}?tab=journal&amp;day=2026-11-29"`);
    expect(day).toContain(`href="/w/${ws}?tab=journal&amp;day=2026-12-01"`);
    expect(day).toMatch(/class="on" aria-label="Monday, November 30, 2026, written" aria-current="date"/);
    expect(day).toContain('1 day written this month');
    const versions = (await t.json(`${api}/versions`, { headers: me.headers })).body['versions'] as { id: string }[];
    expect(versions.length).toBe(2);
    const first = versions[1]!.id;
    expect(day).toContain(`data-journal-rollback="${first}"`);

    const compare = await page(`&day=${DAY}&cmp=${first}`);
    expect(compare).toContain('-First.');
    expect(compare).toContain('+Second.');

    const back = await t.json(`${api}/rollback`, { method: 'POST', headers: me.headers, body: JSON.stringify({ version: first, revision: two.body['revision'] }) });
    expect(back.status).toBe(200);
    expect(back.body['text']).toBe('# Monday\n\nFirst.\n');
    expect(((await t.json(`${api}/versions`, { headers: me.headers })).body['versions'] as unknown[]).length).toBe(3);
    expect((await t.json(`/api/v1/workspaces/${ws}/journal?from=2026-11-01&to=2026-11-30`, { headers: me.headers })).body['days']).toMatchObject([{ day: DAY }]);
    await t.ctx.db.close();
  });

  test("a team workspace shows its journal only once its owner turns it on, and offers no hand edit", async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team', slug: 'team' }) });
    const html = async (q: string): Promise<string> => (await t.app.request(`/w/team${q}`, { headers: me.headers })).text();
    expect(await html('')).not.toMatch(/\?tab=journal" aria-current="page"><svg[^>]*>.*?<\/svg><span class="t">Journal<\/span>/);
    const settings = await (await t.app.request('/settings/spaces/team', { headers: me.headers })).text();
    expect(settings).toContain('data-ws-setting="journal"');
    expect(settings).toContain('<button type="button" aria-pressed="true" data-value="off">Off</button>');
    await t.json('/api/v1/workspaces/team', { method: 'PATCH', headers: me.headers, body: JSON.stringify({ settings: { journal: 'on' } }) });
    const journal = await html('?tab=journal');
    expect(journal).toMatch(/\?tab=journal" aria-current="page"><svg[^>]*>.*?<\/svg><span class="t">Journal<\/span>/);
    expect(journal).toContain('Nothing written on this day.');
    expect(journal).not.toContain('id="jr-text"');
    expect((await t.json(`/api/v1/workspaces/team/journal/${DAY}`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ text: 'x' }) })).status).toBe(403);
    await t.ctx.db.close();
  });
});
