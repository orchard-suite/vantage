import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';

const DAY = '2026-11-30';

/** Ada's personal space, and a Team space she owns. */
const journals = world(async (t) => {
  const me = (await t.bearer('ada')).headers;
  await t.json('/api/v1/workspaces', { method: 'POST', headers: me, body: JSON.stringify({ name: 'Team', slug: 'team' }) });
  return { me, ws: ((await t.json('/api/v1/workspaces', { headers: me })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!.slug };
});

describe('the Journal tab', () => {
  test('a save against a day that moved changes nothing, and a rollback is a new version', async () => {
    const t = await journals();
    const { me, ws } = t.made;
    const api = `/api/v1/workspaces/${ws}/journal/${DAY}`;
    const one = await t.json(api, { method: 'PUT', headers: me, body: JSON.stringify({ text: '# Monday\n\nFirst.\n' }) });
    expect(one.status).toBe(200);
    const two = await t.json(api, { method: 'PUT', headers: me, body: JSON.stringify({ text: '# Monday\n\nSecond.\n', revision: one.body['revision'] }) });
    expect(two.status).toBe(200);
    const stale = await t.json(api, { method: 'PUT', headers: me, body: JSON.stringify({ text: 'lost', revision: one.body['revision'] }) });
    expect([stale.status, stale.body['text']]).toEqual([409, '# Monday\n\nSecond.\n']);

    const versions = async () => (await pageModel(t, `/w/${ws}?tab=journal&day=${DAY}`, me, 'journal')).view.versions;
    const first = (await versions())[1]!.id;
    const back = await t.json(`${api}/rollback`, { method: 'POST', headers: me, body: JSON.stringify({ version: first, revision: two.body['revision'] }) });
    expect([back.status, back.body['text']]).toEqual([200, '# Monday\n\nFirst.\n']);
    const rolled = await versions();
    expect([rolled.length, rolled[0]!.rollback]).toEqual([3, true]);
    expect((await t.json(`/api/v1/workspaces/${ws}/journal?from=2026-11-01&to=2026-11-30`, { headers: me })).body['days']).toMatchObject([{ day: DAY }]);
  });

  test('a team space shows its journal only once its owner turns it on, and takes no hand edit', async () => {
    const t = await journals();
    const { me } = t.made;
    expect((await t.app.request('/w/team?tab=journal', { headers: me })).headers.get('location')).toBe('/w/team');
    await t.json('/api/v1/workspaces/team', { method: 'PATCH', headers: me, body: JSON.stringify({ settings: { journal: 'on' } }) });
    expect((await pageModel(t, '/w/team?tab=journal', me, 'journal')).view.writable).toBe(false);
    expect((await t.json(`/api/v1/workspaces/team/journal/${DAY}`, { method: 'PUT', headers: me, body: JSON.stringify({ text: 'x' }) })).status).toBe(403);
  });
});
