import { beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { auditRow } from '../audit.ts';
import { dayOf } from '../day.ts';
import { agent } from '../mcp/testing.ts';

describe('the Changes room (VAN-5048 point 4)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<TestApp['bearer']>>;
  let sam: Awaited<ReturnType<TestApp['bearer']>>;
  let harbor: { id: string; slug: string };
  let team: string;

  beforeAll(async () => {
    t = await testApp();
    admin = await t.bearer('admin', { admin: true });
    sam = await t.bearer('sam');
    harbor = (
      await t.json('/api/v1/workspaces', {
        method: 'POST',
        headers: admin.headers,
        body: JSON.stringify({ name: 'Harbor' }),
      })
    ).body as { id: string; slug: string };
    await t.json(`/api/v1/workspaces/${harbor.slug}/archive`, {
      method: 'POST',
      headers: admin.headers,
    });
    team = (
      (
        await t.json('/api/v1/admin/teams', {
          method: 'POST',
          headers: admin.headers,
          body: JSON.stringify({ name: 'Floor crew' }),
        })
      ).body as { id: string }
    ).id;
    await t.app.request(`/api/v1/admin/teams/${team}/members/${sam.principal.userId}`, { method: 'PUT', headers: admin.headers });
    const run = (status: string) =>
      auditRow(t.ctx.db, {
        orgId: admin.principal.orgId,
        who: 'scheduler',
        what: 'source.run',
        surface: 'worker',
        target: 'connector:shop-board',
        details: { status },
      });
    await Promise.all([run('ok'), run('ok'), run('failed')]);
  });

  const room = async (q = '') => (await pageModel(t, `/admin/changes${q}`, admin.headers, 'admin-changes')).view;

  test('acts read as sentences, people apart from machines, which fold into one line per source and hour', async () => {
    const m = await room();
    const acts = m.people.flatMap((d) => d.rows);
    expect(acts.map((a) => `${a.verb} ${a.target ?? ''}`.trim())).toEqual(expect.arrayContaining([expect.stringMatching(/^added .+ to Floor crew$/), 'made the team Floor crew', 'archived Harbor', 'made Harbor']));
    // A person reads a name, never the id the audit keeps.
    expect(acts.some((a) => a.who === admin.principal.userId)).toBe(false);
    const folds = m.machines.flatMap((d) => d.rows);
    expect(folds).toHaveLength(1);
    expect([folds[0]?.verb, folds[0]?.n, folds[0]?.failed]).toEqual(['read in', 3, 1]);
    expect(m.window).toBe('The last 7 days');
  });

  test('a reader filters by who, kind of act, workspace, and day', async () => {
    const m = await room();
    expect(m.options.kind.map((o) => o.value)).toEqual(expect.arrayContaining(['Teams', 'Workspaces']));
    const teams = (await room('?kind=Teams')).people.flatMap((d) => d.rows);
    expect(teams.map((a) => a.verb)).toEqual([expect.stringMatching(/^added .+ to$/), 'made the team']);
    const space = (await room(`?workspace=${harbor.id}`)).people.flatMap((d) => d.rows);
    expect(space.every((a) => a.target === 'Harbor')).toBe(true);
    expect(space.length).toBeGreaterThanOrEqual(2);
    expect((await room(`?who=${sam.principal.userId}`)).people).toEqual([]);
    const today = await room(`?day=${dayOf()}`);
    expect([today.filter.day, today.window, today.people.length]).toEqual([dayOf(), 'Today', 1]);
    expect((await room('?day=someday')).filter).toEqual({});
  });

  test('an act with an inverse has Undo, which says what it puts back; undone, the Undo moves to the act that undid it', async () => {
    const acts = (await room()).people.flatMap((d) => d.rows);
    const archived = acts.find((a) => a.verb === 'archived');
    expect(archived?.undo).toMatchObject({
      label: 'Restore it',
      method: 'POST',
      url: `/api/v1/admin/workspaces/${harbor.slug}/restore`,
    });
    expect(archived?.undo?.puts).toStartWith('Harbor comes back as it was');
    const added = acts.find((a) => a.verb.startsWith('added '))!;
    expect(added.undo).toMatchObject({
      method: 'DELETE',
      url: `/api/v1/admin/teams/${team}/members/${sam.principal.userId}`,
    });
    expect(added.undo?.puts).toContain('leaves Floor crew again');
    expect(acts.find((a) => a.verb === 'made Harbor')?.undo).toBeUndefined();
    expect(
      (
        await t.app.request(added.undo!.url, {
          method: added.undo!.method,
          headers: admin.headers,
        })
      ).status,
    ).toBe(204);
    const after = (await room()).people.flatMap((d) => d.rows);
    expect(after.find((a) => a.id === added.id)?.undo).toBeUndefined();
    expect(after.find((a) => a.verb.startsWith('took '))?.undo).toMatchObject({
      method: 'PUT',
      puts: expect.stringContaining('is back in Floor crew'),
    });
  });

  test('a reorganization nobody undid offers its undo, which names the moves it puts back; undone, it offers none', async () => {
    const home = ((await t.json('/api/v1/workspaces', { headers: admin.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    await (await agent(t, admin.headers)).call('vantage_write', { writes: [{ address: `${home}/shop-map`, text: 'title: Shop map\nnodes:\n  - name: Orders API\n    type: api\n' }] });
    const done = await t.json('/api/v1/reorganizations', { method: 'POST', headers: admin.headers, body: JSON.stringify({ steps: [{ thing: `${home}/shop-map`, slug: 'atlas' }] }) });
    expect(done.status).toBe(200);
    const moved = (await room('?kind=Reorganizations')).people.flatMap((d) => d.rows)[0];
    expect(moved?.undo).toMatchObject({ method: 'POST', url: `/api/v1/reorganizations/${(done.body as { id: string }).id}/undo`, puts: `Moves 1 thing back where they were: ${home}/atlas back to ${home}/shop-map. Old addresses keep working.` });
    expect((await t.app.request(moved!.undo!.url, { method: 'POST', headers: { ...admin.headers, 'content-type': 'application/json' }, body: '{}' })).status).toBe(200);
    // Undone, the act offers nothing; the undo is a reorganization of its own, which moves it all again.
    const after = (await room('?kind=Reorganizations')).people.flatMap((d) => d.rows);
    expect(after.find((a) => a.id === moved!.id)?.undo).toBeUndefined();
    expect(after[0]?.undo?.puts).toBe(`Moves 1 thing back where they were: ${home}/shop-map back to ${home}/atlas. Old addresses keep working.`);
  });

  test('only an admin opens the room', async () => {
    expect((await t.app.request('/admin/changes', { headers: sam.headers })).status).toBe(403);
  });
});
