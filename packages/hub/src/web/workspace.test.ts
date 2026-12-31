import { describe, expect, test } from 'bun:test';
import { pageModel, partOf, spaceSettings, world, SAMPLE_YAML } from '../testing.ts';

/** An author's personal space with the sample, a viewer granted on it, and the space's settings with a connector. */
const space = world(async (t) => {
  const me = await t.bearer('author');
  const viewer = await t.bearer('viewer');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  await t.json(`/api/v1/workspaces/${ws}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Azure', connector: 'push', clientId: 'app-azure' }) });
  await t.json(`/api/v1/workspaces/${ws}/grants`, { method: 'POST', headers: me.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: viewer.principal.userId }) });
  return { me: me.headers, viewer: viewer.headers, ws };
});

describe('space page', () => {
  test('opens to its members, and to nobody signed out or at a space that is not there', async () => {
    const t = await space();
    const { me, ws } = t.made;
    expect(partOf((await pageModel(t, `/w/${ws}?tab=overview`, me, 'room')).view.board, 'space-docs').docs.map((d) => d.slug)).toEqual(['sample']);
    expect((await t.app.request(`/w/${ws}`)).status).toBe(401);
    expect((await t.app.request(`/w/${ws}?tab=overview`)).status).toBe(401);
    expect((await t.app.request('/w/nope', { headers: me })).status).toBe(404);
  });

  test('an old link to the Activity tab opens the section, which a viewer reads and an outsider does not', async () => {
    const t = await space();
    const { viewer, ws } = t.made;
    const to = (await t.app.request(`/w/${ws}?tab=activity`, { headers: viewer, redirect: 'manual' })).headers.get('location');
    expect(to).toBe(`/w/${ws}/activity`);
    expect((await pageModel(t, to!, viewer, 'space-activity')).view.lines.map((l) => l.verb)).toContain('saved a new version of');
    expect((await t.app.request(to!, { headers: (await t.bearer('outsider')).headers })).status).toBe(403);
  });

  test('a viewer reads the settings with no members and no run buttons', async () => {
    const t = await space();
    const { me, viewer, ws } = t.made;
    expect((await spaceSettings(t, ws, me)).members?.rows.map((r) => r.role)).toContain('author');
    expect((await t.app.request(`/w/${ws}?tab=members`, { headers: viewer, redirect: 'manual' })).headers.get('location')).toBe(`/settings/spaces/${ws}#sp-members`);
    const seen = await spaceSettings(t, ws, viewer);
    expect(seen.members).toBeUndefined();
    expect(seen.connectors?.cards.length).toBe(1);
    expect([...(seen.connectors?.cards ?? []), ...(seen.publications?.lines ?? [])].filter((x) => x.run)).toEqual([]);
  });
});
