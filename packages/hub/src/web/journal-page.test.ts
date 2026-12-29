import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { seeded } from '../jobs/fixture.ts';
import { makeRule } from '../jobs/rules.ts';
import { liveInstalls } from '../jobs/install.ts';
import { dayOf, dayStart } from '../day.ts';
import { requireWorkspace } from '../authz.ts';
import { journalPage } from './journal-page.ts';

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

  test("a day's notes stay off the page until their reader turns them on; a turn sent again replaces its own, and a strike and a hand edit both reach the writer", async () => {
    const t = await journals();
    const { me, ws } = t.made;
    const api = `/api/v1/workspaces/${ws}/journal/${DAY}`;
    const notes = async (body: unknown) => (await t.json('/api/v1/journal/notes', { method: 'POST', headers: me, body: JSON.stringify(body) })).body;
    const page = async () => (await pageModel(t, `/w/${ws}?tab=journal&day=${DAY}`, me, 'journal')).view.notes;
    const one = await t.json(api, { method: 'PUT', headers: me, body: JSON.stringify({ text: '# Monday\n\n## The till\n\nIt was short.\n\nKeep this line.\n' }) });
    expect(await notes({ day: DAY, notes: [{ subject: 'Till', who: 'me', text: 'asked why the till was 40 short', turn: 't1' }, { subject: 'Till', who: 'agent', text: 'blamed the drawer', turn: 't1' }] })).toMatchObject({ kept: 2, notes: 2 });
    expect(await notes({ day: DAY, notes: [{ subject: 'Till', who: 'agent', text: 'found it rounded twice, code 1234', turn: 't1' }], rename: { Till: 'The till' } })).toMatchObject({ replaced: 2, notes: 1 });
    expect(await page()).toEqual({ count: 1, shown: [] });
    expect((await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me, body: JSON.stringify({ 'journal.notes': 'show' }) })).status).toBe(200);
    expect(await page()).toMatchObject({ count: 1, shown: [{ subject: 'The till', at: expect.any(String), facts: [{ who: 'agent' }] }] });
    await t.json(api, { method: 'PUT', headers: me, body: JSON.stringify({ text: '# Monday\n\n## The till\n\nIt was short.\n', revision: one.body['revision'] }) });
    await t.json(`${api}/strike`, { method: 'POST', headers: me, body: JSON.stringify({ text: ['code 1234'] }) });
    const read = (await t.json(`/api/v1/journal/notes?day=${DAY}`, { headers: me })).body;
    expect(read['notes']).toMatchObject([{ text: 'found it rounded twice, [struck]' }]);
    expect((read['byHand'] as unknown[]).at(-1)).toMatchObject({ removed: ['Keep this line.'] });
  });

  test('a team space shows its journal only once its owner turns it on, and takes no hand edit', async () => {
    const t = await journals();
    const { me } = t.made;
    expect((await t.app.request('/w/team?tab=journal', { headers: me })).headers.get('location')).toBe('/w/team');
    await t.json('/api/v1/workspaces/team', { method: 'PATCH', headers: me, body: JSON.stringify({ settings: { journal: 'on' } }) });
    expect((await pageModel(t, '/w/team?tab=journal', me, 'journal')).view.writable).toBe(false);
    expect((await t.json(`/api/v1/workspaces/team/journal/${DAY}`, { method: 'PUT', headers: me, body: JSON.stringify({ text: 'x' }) })).status).toBe(403);
  });

  test("a job's delivery shows on its person's journal, before the first subject written after it, as its run left the page; an admin viewing as them sees it ran but nothing kept in their area", async () => {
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
    // The journal job's own runs that day, one each turn and more than a day shows, are the journal's own writing and crowd out no delivery.
    await t.ctx.db.query(`insert into job_installs select (jsonb_populate_record(null::job_installs, to_jsonb(i) || '{"id": "ins-jr", "template": "journal", "trigger": {"on": "turns"}}')).* from job_installs i where i.id = $1`, [install.id]);
    const journaling = { id: 'ins-jr' };
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) select 'run-jr-' || n, $1, $2, $3, 'run-jr-' || n, '{}', $4::timestamptz + n * interval '1 second' from generate_series(1, 30) n", [ada.principal.orgId, journaling.id, bob.principal.userId, at('10:15')]);
    await t.ctx.db.query("insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id) select 'a-run-jr-' || n, $1, 'run-jr-' || n, $2, 'journal', $3, 'made', 'Journal page', $4, $5 from generate_series(1, 30) n", [ada.principal.orgId, journaling.id, bob.principal.userId, `document:${docId}`, wsId]);
    // The admin's own job delivered that day too, which is theirs, never part of another person's journal.
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) values ('run-ada', $1, $2, $3, 'run-ada', '{}', $4)", [ada.principal.orgId, install.id, ada.principal.userId, at('10:30')]);
    await t.ctx.db.query("insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id) values ('a-run-ada', $1, 'run-ada', $2, 'day-brief', $3, 'made', 'Ada brief', $4, $5)", [ada.principal.orgId, install.id, ada.principal.userId, `document:${docId}`, wsId]);
    // A fenced job wrote into Bob's restricted area at noon.
    const on = await t.json(`/api/v1/admin/users/${bob.principal.userId}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ area: true }) });
    const area = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [String(on.body['area'])]))[0]!.id;
    expect((await t.json(`/api/v1/workspaces/${String(on.body['area'])}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Pay letter', yaml: yaml.replace('Briefing', 'Pay letter'), pages: { 'pages/brief.md': '# Pay\n\nA raise in January.\n' } }) })).status).toBe(201);
    const letter = (await t.ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1', [area]))[0]!.id;
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) values ('run-ss', $1, $2, $3, 'run-ss', '{}', $4)", [ada.principal.orgId, install.id, bob.principal.userId, at('12:00')]);
    await t.ctx.db.query("insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id) values ('a-run-ss', $1, 'run-ss', $2, 'day-brief', $3, 'made', 'Pay letter', $4, $5)", [ada.principal.orgId, install.id, bob.principal.userId, `document:${letter}`, area]);
    const page = `/w/${ws.slug}?tab=journal&day=${day}`;
    const mine = (await pageModel(t, page, bob.headers, 'journal')).view;
    const second = mine.subjects.find((s) => s.text === 'Beta')!.id;
    const seen = (v: Pick<typeof mine, 'delivered'>) => v.delivered.map((d) => [d.title, d.before ?? null, d.html.includes('till is short'), d.html.includes('till balances') || d.html.includes('raise'), d.restricted, d.kept]);
    expect(seen(mine)).toEqual([
      ['Morning brief', second, true, false, false, false],
      ['Pay letter', null, false, true, true, false],
      ['Evening brief', null, false, true, false, false],
    ]);
    const viewing = { ...bob.principal, viewAs: { by: ada.principal.userId } };
    const asBob = await journalPage(t.ctx, await requireWorkspace(t.ctx.db, viewing, ws.slug, 'viewer'), { day }, viewing);
    expect(seen(asBob)).toEqual([
      ['Morning brief', second, true, false, false, false],
      ['day-brief', null, false, false, true, true],
      ['Evening brief', null, false, true, false, false],
    ]);
    expect(JSON.stringify(asBob.delivered[1])).not.toContain('Pay letter');
    const visiting = await t.app.request(page, { headers: { ...ada.headers, 'x-vantage-page': '1' } });
    expect(visiting.status).toBe(200);
    expect((await pageModel(t, page, ada.headers, 'journal')).view.delivered).toEqual([]);
  });
});

