import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { dayOf } from '../day.ts';
import { EMPTY_REVISION } from '../journal/store.ts';

const DAY = '2026-11-30';

describe('the Journal tab', () => {
  test('opens on today, writes by hand, marks written days, compares, and rolls back as a new version', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const page = async (q: string) => pageModel(t, `/w/${ws}?tab=journal${q}`, me.headers, 'journal');

    const today = await page('');
    expect(today.node).toBe('part:journal');
    expect(today.view).toMatchObject({ day: dayOf(), today: dayOf(), revision: EMPTY_REVISION, writable: true, body: { kind: 'day', parts: [] } });
    expect(today.view.last).toBeUndefined();

    const api = `/api/v1/workspaces/${ws}/journal/${DAY}`;
    const one = await t.json(api, { method: 'PUT', headers: me.headers, body: JSON.stringify({ text: '# Monday\n\nFirst.\n' }) });
    expect(one.status).toBe(200);
    const two = await t.json(api, { method: 'PUT', headers: me.headers, body: JSON.stringify({ text: '# Monday\n\nSecond.\n', revision: one.body['revision'] }) });
    expect(two.status).toBe(200);
    // A save against the first revision finds the day moved and changes nothing.
    const stale = await t.json(api, { method: 'PUT', headers: me.headers, body: JSON.stringify({ text: 'lost', revision: one.body['revision'] }) });
    expect(stale.status).toBe(409);
    expect(stale.body['text']).toBe('# Monday\n\nSecond.\n');

    const day = (await page(`&day=${DAY}`)).view;
    expect(day.body.kind === 'day' && day.body.parts[0]!.html).toContain('Second.');
    expect(day.written).toEqual([DAY]);
    expect(day.month).toBe('2026-11');
    expect(day.revision).toBe(String(two.body['revision']));
    expect(day.versions).toHaveLength(2);
    expect(day.versions[0]!.who).toContain('by hand');
    const first = day.versions[1]!.id;

    const compare = (await page(`&day=${DAY}&cmp=${first}`)).view.body;
    expect(compare.kind === 'compare' && compare.diff).toContain('-First.');
    expect(compare.kind === 'compare' && compare.diff).toContain('+Second.');
    const read = (await page(`&day=${DAY}&v=${first}`)).view.body;
    expect(read.kind === 'read' && read.html).toContain('First.');

    const back = await t.json(`${api}/rollback`, { method: 'POST', headers: me.headers, body: JSON.stringify({ version: first, revision: two.body['revision'] }) });
    expect(back.status).toBe(200);
    expect(back.body['text']).toBe('# Monday\n\nFirst.\n');
    const rolled = (await page(`&day=${DAY}`)).view.versions;
    expect(rolled).toHaveLength(3);
    expect(rolled[0]!.rollback).toBe(true);
    expect((await t.json(`/api/v1/workspaces/${ws}/journal?from=2026-11-01&to=2026-11-30`, { headers: me.headers })).body['days']).toMatchObject([{ day: DAY }]);
    await t.ctx.db.close();
  });

  test("a team workspace shows its journal only once its owner turns it on, and offers no hand edit", async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team', slug: 'team' }) });
    const off = await t.app.request('/w/team?tab=journal', { headers: me.headers });
    expect(off.headers.get('location')).toBe('/w/team');
    const settings = await (await t.app.request('/settings/spaces/team', { headers: me.headers })).text();
    expect(settings).toContain('data-ws-setting="journal"');
    expect(settings).toContain('<button type="button" aria-pressed="true" data-value="off">Off</button>');
    await t.json('/api/v1/workspaces/team', { method: 'PATCH', headers: me.headers, body: JSON.stringify({ settings: { journal: 'on' } }) });
    const journal = await pageModel(t, '/w/team?tab=journal', me.headers, 'journal');
    expect(journal.view.writable).toBe(false);
    expect(journal.view.body).toEqual({ kind: 'day', parts: [] });
    expect((await t.json(`/api/v1/workspaces/team/journal/${DAY}`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ text: 'x' }) })).status).toBe(403);
    await t.ctx.db.close();
  });
});
