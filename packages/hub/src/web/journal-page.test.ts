import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { seeded } from '../jobs/fixture.ts';
import { makeRule } from '../jobs/rules.ts';
import { liveInstalls } from '../jobs/install.ts';
import { dayOf, dayStart } from '../day.ts';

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

  test("a job's delivery shows to the journal's owner alone, before the first subject written after it, as its run left the page", async () => {
    const { t, ada, bob } = await seeded();
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
    const ws = ((await t.json('/api/v1/workspaces', { headers: bob.headers })).body['workspaces'] as { slug: string; kind: string; id: string }[]).find((w) => w.kind === 'personal')!;
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    const day = dayOf();
    const at = (hm: string): Date => new Date(dayStart().getTime() + (Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3))) * 60_000);
    const api = `/api/v1/workspaces/${ws.slug}/journal/${day}`;
    const yaml = 'title: Briefing\nviews:\n  - id: brief\n    kind: doc\n    title: Brief\n    file: pages/brief.md\n';
    const one = await t.json(api, { method: 'PUT', headers: bob.headers, body: JSON.stringify({ text: '# Day\n\n## Alpha\n\nA.\n' }) });
    const doc = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Briefing', yaml, pages: { 'pages/brief.md': '# Brief\n\nThe till is short.\n' } }) });
    expect(doc.status).toBe(201);
    await t.json(api, { method: 'PUT', headers: bob.headers, body: JSON.stringify({ text: '# Day\n\n## Alpha\n\nA.\n\n## Beta\n\nB.\n', revision: one.body['revision'] }) });
    const docId = (await t.ctx.db.query<{ id: string }>("select id from documents where workspace_id = $1 and name = 'Briefing'", [wsId]))[0]!.id;
    const first = (await t.ctx.db.query<{ id: string; head_version_id: string }>('select id, head_version_id from documents where id = $1', [docId]))[0]!.head_version_id;
    const saved = await t.json(`/api/v1/workspaces/${ws.slug}/documents/briefing`, { method: 'PUT', headers: bob.headers, body: JSON.stringify({ yaml, expectedVersion: first, pages: { 'pages/brief.md': '# Brief\n\nThe till balances.\n' } }) });
    expect(saved.status).toBe(200);
    // The day as it happened: Alpha written, the morning brief, Beta written, the evening brief.
    const [beta, alpha] = (await t.ctx.db.query<{ id: string }>('select id from journal_versions where workspace_id = $1 and day = $2 order by created_at desc', [wsId, day])).map((r) => r.id);
    const [evening, morning] = (await t.ctx.db.query<{ id: string }>('select id from versions where document_id = $1 order by created_at desc', [docId])).map((r) => r.id);
    for (const [table, id, hm] of [['journal_versions', alpha, '09:00'], ['versions', morning, '09:30'], ['journal_versions', beta, '11:00'], ['versions', evening, '13:05']] as const) await t.ctx.db.query(`update ${table} set created_at = $1 where id = $2`, [at(hm), id]);
    for (const [run, hm, title] of [['run-am', '10:00', 'Morning brief'], ['run-pm', '13:00', 'Evening brief']] as const) {
      await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) values ($1, $2, $3, $4, $1, '{}', $5)", [run, ada.principal.orgId, install.id, bob.principal.userId, at(hm)]);
      await t.ctx.db.query("insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id) values ($1, $2, $3, $4, 'day-brief', $5, 'made', $6, $7, $8)", [`a-${run}`, ada.principal.orgId, run, install.id, bob.principal.userId, title, `document:${docId}`, wsId]);
    }
    // The admin's own job delivered that day too, which is theirs, never part of another person's journal.
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) values ('run-ada', $1, $2, $3, 'run-ada', '{}', $4)", [ada.principal.orgId, install.id, ada.principal.userId, at('10:30')]);
    await t.ctx.db.query("insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id) values ('a-run-ada', $1, 'run-ada', $2, 'day-brief', $3, 'made', 'Ada brief', $4, $5)", [ada.principal.orgId, install.id, ada.principal.userId, `document:${docId}`, wsId]);
    const page = `/w/${ws.slug}?tab=journal&day=${day}`;
    const mine = (await pageModel(t, page, bob.headers, 'journal')).view;
    expect(mine.delivered.map((d) => [d.title, d.before ?? null, d.html.includes('till is short'), d.html.includes('till balances')])).toEqual([
      ['Morning brief', mine.subjects.find((s) => s.text === 'Beta')!.id, true, false],
      ['Evening brief', null, false, true],
    ]);
    const visiting = await t.app.request(page, { headers: { ...ada.headers, 'x-vantage-page': '1' } });
    expect(visiting.status).toBe(200);
    expect((await pageModel(t, page, ada.headers, 'journal')).view.delivered).toEqual([]);
  });
});

