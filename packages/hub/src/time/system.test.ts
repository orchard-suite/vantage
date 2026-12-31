/** Hours from a time system (VAN-3097): whole periods replaced, people and programs matched when read, capacity from the calendar, utilization behind the analytics grant, and labor cost by program for the catalog. */
import { describe, expect, test } from 'bun:test';
import { HOUR_MS, workCalendar } from './working.ts';
import { TimeSchema, type TimeInput } from '@vantage/connectors';
import { bare } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { sourceById } from '../sources/repo.ts';
import { ingestBatch } from '../sources/ingest.ts';
import { write } from '../text/change.ts';
import { zoomOf } from '../analytics/read.ts';
import { laborOf } from '../catalog/labor.ts';
import { utilizationOf, windowOf } from './utilization.ts';
import { utilizationThing } from './utilization-text.ts';
import { sheetOf, weekDays, weekOf } from './sheet.ts';

const OCTOBER: TimeInput = {
  system: 'netsuite',
  periods: [{ from: '2026-10-01', to: '2026-11-01' }],
  people: [
    { id: '101', name: 'Ada Example', email: 'ada@example.com', calendar: '1' },
    { id: '102', name: 'Bob Sample', email: 'bob@example.com' },
    { id: '103', name: 'Eve Sample', email: 'eve@example.org' },
  ],
  lines: [
    { id: '501:7001:33', project: '501', projectId: 'PRJ-1042', projectName: 'Beacon', taskName: 'Build', taskCode: 'DEV' },
    { id: '502:7002:34', project: '502', projectId: 'PRJ-2001', projectName: 'Comet', taskName: 'Build', taskCode: 'DEV' },
    { id: '502:7003:34', project: '502', projectId: 'PRJ-2001', projectName: 'Comet', taskName: 'Review', taskCode: 'QA' },
    { id: '509::', project: '509', projectId: 'PRJ-9999' },
  ],
  calendars: [{ id: '1', hoursPerDay: 7.5, workdays: [1, 2, 3, 4, 5], nonWorking: ['2026-10-12'] }],
  hours: [
    { person: '101', line: '501:7001:33', day: '2026-10-01', hours: 8 },
    { person: '102', line: '502:7002:34', day: '2026-10-02', hours: 6 },
    { person: '102', line: '502:7003:34', day: '2026-10-02', hours: 2 },
    { person: '103', line: '509::', day: '2026-10-05', hours: 4 },
  ],
  planned: [{ person: '101', line: '501:7001:33', day: '2026-10-02', hours: 8 }],
  labor: [
    { project: '501', month: '2026-10', amount: 1000, currency: 'USD' },
    { project: '502', month: '2026-10', amount: 500, currency: 'USD' },
    { project: '509', month: '2026-10', amount: 100, currency: 'USD' },
  ],
};

async function seeded() {
  const t = await bare();
  const root = await t.bearer('root', { admin: true });
  const ada = await t.bearer('ada', { admin: false });
  const carol = await t.bearer('carol', { admin: false });
  const org = ada.principal.orgId;
  const ws = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'ada'"))[0]!.id;
  await replaceScopes(t.ctx.db, org, 'hub', [
    { id: 'dept', name: 'Payments', kind: 'department', steward: 'ada@example.com', facets: [], profile: {}, topics: {} },
    { id: 'beacon', name: 'Beacon', kind: 'program', parent: 'dept', facets: [], profile: {}, topics: {} },
    { id: 'comet', name: 'Comet', kind: 'program', parent: 'dept', facets: [], profile: {}, topics: {} },
  ]);
  // The organization's charge lines at `time` (VAN-3095): a task code narrows a line to one program.
  const lines = { beacon: [{ id: 'beacon', project: 'Beacon', 'project-id': 'PRJ-1042' }, { id: 'comet-qa', project: 'Comet', 'project-id': 'PRJ-2001', code: 'QA' }], comet: [{ id: 'comet', project: 'Comet', 'project-id': 'PRJ-2001' }] };
  await t.ctx.db.query("update orgs set settings = jsonb_set(settings, '{time}', $2::jsonb) where id = $1", [org, JSON.stringify({ 'charge-lines': lines })]);
  await setWorkspaceScope(t.ctx.db, org, ws, 'dept');
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'viewer')", [org, ws, carol.principal.userId]);
  await t.ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, enabled) values ('ns1', $1, $2, 'NetSuite', 'netsuite', 'push', '{}', 'ns-client', true)", [org, ws]);
  const push = async (time: TimeInput) => ingestBatch(t.ctx, { source: (await sourceById(t.ctx.db, 'ns1'))!, batch: { source: 'netsuite', observed: new Date().toISOString(), partial: true, entities: [], relations: [], time: TimeSchema.parse(time) }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'connector-client:ns-client' });
  const read = async (who: typeof ada, zoom: string, part = 'month:2026-10') => utilizationOf(t.ctx, who.principal, await zoomOf(t.ctx, who.principal, zoom), windowOf(part));
  return { t, root, ada, carol, org, push, read };
}

describe('hours from a time system', () => {
  test('a month reads as hours over capacity by program, person, and week; capacity is the calendar less its days off, else the expected hours', async () => {
    const { t, root, ada, org, push, read } = await seeded();
    // The calendar's day off is out of a request's working time too: Friday 16:00 to Tuesday 10:00 is two hours, not ten.
    const worked = async () => (await workCalendar(t.ctx.db, org)).between(Date.parse('2026-10-09T16:00Z'), Date.parse('2026-10-13T10:00Z')) / HOUR_MS;
    expect(await worked()).toBe(10);
    await push(OCTOBER);
    expect(await worked()).toBe(2);
    // Planned time is the plan the person's timesheet shows beside what they logged.
    expect((await sheetOf(t.ctx, ada.principal, ada.principal.userId, weekDays(weekOf('2026-10-02')))).plannedTotal).toBe(8);
    const a = await read(root, 'estate');
    // October 2026 has 22 weekdays. Ada's calendar holds 7.5 hours and one day off: 157.5. Bob and Eve have none: 176 each.
    expect(a.totals).toMatchObject({ hours: 20, planned: 8, capacity: 509.5, people: 3 });
    expect(a.people.map((x) => [x.name, x.hours, x.capacity])).toEqual([['Ada Example', 8, 157.5], ['Bob Sample', 8, 176], ['Eve Sample', 4, 176]]);
    // A task code places a line before its project does.
    expect(a.programs.map((x) => [x.name, x.hours, x.people, x.capacity])).toEqual([['Beacon', 10, 2, 333.5], ['Comet', 6, 1, 176], ['no program', 4, 1, 176]]);
    expect(a.unplaced).toBe(4);
    expect(a.weeks.map((w) => [w.from, w.hours])).toEqual([['2026-09-28', 16], ['2026-10-05', 4], ['2026-10-12', 0], ['2026-10-19', 0], ['2026-10-26', 0]]);
  });

  test('a push replaces its whole period and nothing outside it', async () => {
    const { root, push, read } = await seeded();
    await push(OCTOBER);
    await push({ ...OCTOBER, periods: [{ from: '2026-09-01', to: '2026-10-01' }], hours: [{ person: '101', line: '501:7001:33', day: '2026-09-30', hours: 3 }], planned: [], labor: [] });
    expect((await read(root, 'estate')).totals.hours).toBe(20);
    await push({ ...OCTOBER, hours: [{ person: '101', line: '501:7001:33', day: '2026-10-01', hours: 4 }], planned: [], labor: [] });
    expect((await read(root, 'estate')).totals).toMatchObject({ hours: 4, planned: 0, people: 1 });
    expect((await read(root, 'estate', 'month:2026-09')).totals.hours).toBe(3);
  });

  test("a zoom reads its programs' hours; hours by person open as numbers about people do", async () => {
    const { t, ada, carol, push, read } = await seeded();
    await push(OCTOBER);
    const dept = await read(carol, 'dept');
    expect(dept.totals).toMatchObject({ hours: 16, people: 2 });
    expect(dept.people).toEqual([]);
    expect((await read(ada, 'dept')).people.map((x) => x.name)).toEqual(['Ada Example']);
    await write(t.ctx, ada.principal, [{ address: 'analytics-grants', text: 'scopes:\n  dept: { grants: [carol@example.com] }\n' }], undefined, { surface: 'mcp' });
    expect((await read(carol, 'dept')).people.map((x) => x.name)).toEqual(['Ada Example', 'Bob Sample']);
    expect((await read(carol, 'dept', 'week:2026-10-01')).window).toEqual({ kind: 'week', from: '2026-09-28', to: '2026-10-05' });
    // The estate is for Platform admins and org readers.
    expect(await read(carol, 'estate').then(() => 'read', () => 'refused')).toBe('refused');
    const text = await utilizationThing(t.ctx, carol.principal, 'dept', 'month:2026-10');
    expect(text).toContain('## By program (2)');
    expect(text).toContain('- Beacon: 10 h by 2 people, 3% of their capacity, 8 h planned');
    expect(text).toContain('- Bob Sample: 8 h of 176 h (5%)');
  });

  test("the catalog's time system id places a person, and labor cost leaves by program and month with no person or rate", async () => {
    const { t, root, carol, org, push, read } = await seeded();
    await push(OCTOBER);
    await t.ctx.db.query("insert into person_time_ids (org_id, time_id, user_id) values ($1, '103', $2)", [org, carol.principal.userId]);
    expect((await read(root, 'estate')).people.find((x) => x.name === 'Eve Sample')?.userId).toBe(carol.principal.userId);
    const labor = await laborOf(t.ctx, org);
    expect(labor.map((e) => [e.blueprint, e.title, e.fields])).toEqual([
      ['vantage_labor', 'Beacon, 2026-10', { scope: 'beacon', month: '2026-10', amount: 1000, currency: 'USD' }],
      ['vantage_labor', 'Comet, 2026-10', { scope: 'comet', month: '2026-10', amount: 500, currency: 'USD' }],
    ]);
  });
});
