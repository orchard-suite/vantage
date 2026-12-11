/** A person logs time on items and off them, and reads it as a timesheet by charge line, week, and month (VAN-3095). */
import { beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { hold, move, put } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import { createAgent } from '../auth/agents.ts';
import { rebuild } from '../tracking/store.ts';
import { refreshFacts } from '../analytics/count.ts';
import { history } from '../tracking/read.ts';
import { findItem } from '../tracking/access.ts';
import { replacePlanned } from './planned.ts';
import { activeSpans } from './suggest.ts';
import { copyWeek, timesheetThing } from './text.ts';
import { addDays, sheetOf, weekDays, weekOf } from './sheet.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
  - id: storefront
    name: Storefront
    kind: program
    parent: acme
    steward: bob@example.com
workspaces:
  shop: { owner: acme, program: storefront }
`;

const SETTINGS = `expected: { sun: 0, mon: 8, tue: 8, wed: 8, thu: 8, fri: 8, sat: 0 }
categories:
  - id: meetings
    name: Meetings
  - id: leave
    name: Leave
    line: { project: Leave, task: Paid time off, code: PTO }
charge-lines:
  storefront:
    - { id: build, project: Storefront rebuild, task: Build, code: '4000', project-id: P-100, service-item: Engineering }
`;

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** A Monday in the past, so every day of its week can be logged and none is today. */
const MONDAY = '2026-11-16';
const SUNDAY = weekOf(MONDAY);

describe('time on items and the timesheet', () => {
  let t: TestApp;
  let ada: { principal: Principal; headers: Record<string, string> };
  let bob: { principal: Principal; headers: Record<string, string> };
  let adaAgent: Agent;
  let admin: Agent;
  let root: Record<string, string>;
  beforeAll(async () => {
    t = await testApp();
    root = (await t.bearer('root', { admin: true })).headers;
    admin = await agent(t, root);
    ada = await t.bearer('ada');
    bob = await t.bearer('bob');
    adaAgent = await agent(t, ada.headers);
    await adaAgent.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
    await adaAgent.call('vantage_write', { writes: [{ address: 'shop/work', text: WORK }] });
    const wsId = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] })).toContain('saved');
    for (const title of ['Rebuild the cart', 'Fix checkout', 'Price list']) await put(t.ctx, ada.principal, { kind: 'SW', title, owner: 'me' }, undefined);
  });

  test('a Platform admin sets the time settings; a steward changes only their own scope\'s lines', async () => {
    expect((await adaAgent.attempt('vantage_write', { writes: [{ address: 'time', text: SETTINGS }] })).text).toContain('only whoever acts in the Organization room');
    expect(await admin.call('vantage_write', { writes: [{ address: 'time', text: SETTINGS }] })).toContain('saved time');
    expect(await adaAgent.call('vantage_read', { addresses: ['time'] })).toContain('Storefront rebuild');
    const bobAgent = await agent(t, bob.headers);
    const added = await bobAgent.call('vantage_patch', { edits: [{ address: 'time', old: "    - id: build", new: "    - id: support\n      project: Storefront rebuild\n      task: Support\n    - id: build" }] });
    expect(added).toContain('saved time');
    expect((await adaAgent.attempt('vantage_patch', { edits: [{ address: 'time', old: 'name: Meetings', new: 'name: Standups' }] })).text).toContain('only whoever acts in the Organization room');
  });

  test('an agent fills its person\'s week; each entry is an event in the item\'s log and the sheet reads by charge line', async () => {
    const tue = addDays(MONDAY, 1);
    const week = `person: ada@example.com
week: ${SUNDAY}
entries:
  - { day: ${MONDAY}, item: SW-1, hours: 6, line: storefront/build, note: cart totals }
  - { day: ${MONDAY}, category: meetings, program: storefront, hours: 1 }
  - { day: ${tue}, item: sw-2, hours: 3 }
  - { day: ${tue}, category: leave, hours: 4 }
`;
    const said = await adaAgent.call('vantage_write', { writes: [{ address: `timesheet/${MONDAY}`, text: week }] });
    expect(said).toContain('6 h on SW-1');
    // Two lines fit storefront now, and SW-2 named none: it took Ada's last pick.
    const sw2 = await t.ctx.db.query<{ data: { line?: string; hours: number }; agent_id: string | null }>("select e.data, e.agent_id from item_events e join items i on i.id = e.item_id where i.key = 'SW-2' and e.type = 'timed'");
    expect(sw2[0]!.data).toMatchObject({ hours: 3, line: 'storefront/build' });
    const t1 = await timesheetThing(t.ctx, ada.principal, MONDAY, undefined);
    const rows = t1.sheet.rows.map((r) => [r.line?.project, r.line?.task, r.total]);
    expect(rows).toEqual([
      ['Leave', 'Paid time off', 4],
      ['Storefront rebuild', 'Build', 10],
    ]);
    expect(t1.sheet.logged).toEqual([0, 7, 7, 0, 0, 0, 0]);
    // Every workday up to today that logged under 8 is short.
    expect(t1.sheet.short).toEqual([false, true, true, true, true, true, false]);
    expect(t1.sheet.programs.map((x) => [x.name, x.hours])).toEqual([['Storefront', 10], ['No program', 4]]);
    // The log folds to the table: time changes no item state.
    const f = await findItem(t.ctx, ada.principal, 'SW-1');
    const r = await rebuild(t.ctx.db, f.item.id);
    expect(r.folded).toEqual(r.stored);
    // Reading the week and writing it back unchanged changes nothing.
    expect(await adaAgent.call('vantage_write', { writes: [{ address: `timesheet/${MONDAY}`, text: t1.text }] })).toContain('unchanged');
  });

  test("a person's hours show to them, their manager, Platform admins, org readers, and analytics grant holders (VAN-3094)", async () => {
    const f = await findItem(t.ctx, bob.principal, 'SW-1');
    expect((await history(t.ctx, f)).lines.join('\n')).not.toContain('logged');
    expect((await history(t.ctx, await findItem(t.ctx, ada.principal, 'SW-1'))).lines.join('\n')).toContain('logged 6 h');
    const bobAgent = await agent(t, bob.headers);
    expect((await bobAgent.attempt('vantage_read', { addresses: [`timesheet/${MONDAY}/ada@example.com`] })).text).toContain('not yours to read');
    expect(await admin.call('vantage_read', { addresses: [`timesheet/${MONDAY}/ada@example.com`] })).toContain('Storefront rebuild');
    // Her manager, as the catalog relates them, reads it all.
    await t.ctx.db.query('insert into person_managers (org_id, user_id, manager_id) values ($1, $2, $3)', [ada.principal.orgId, ada.principal.userId, bob.principal.userId]);
    expect((await history(t.ctx, f)).lines.join('\n')).toContain('logged 6 h');
    expect(await bobAgent.call('vantage_read', { addresses: [`timesheet/${MONDAY}/ada@example.com`] })).toContain('Storefront rebuild');
    await t.ctx.db.query('delete from person_managers where org_id = $1', [ada.principal.orgId]);
    // A grant on the workspace opens the time on its items.
    await adaAgent.call('vantage_write', { writes: [{ address: 'analytics-grants', text: 'workspaces:\n  shop: [bob@example.com]\n' }] });
    expect((await history(t.ctx, f)).lines.join('\n')).toContain('logged 6 h');
    expect(await bobAgent.call('vantage_read', { addresses: [`timesheet/${MONDAY}/ada@example.com`] })).toContain('SW-1');
    await adaAgent.call('vantage_write', { writes: [{ address: 'analytics-grants', text: '{}\n' }] });
    expect((await history(t.ctx, f)).lines.join('\n')).not.toContain('logged');
    // A person writes only their own sheet.
    expect((await admin.attempt('vantage_write', { writes: [{ address: `timesheet/${MONDAY}/ada@example.com`, text: `week: ${SUNDAY}\nperson: x\nentries: []\n` }] })).text).toContain('only their own');
  });

  test('dropping an entry takes it back; planned time sits beside logged; a month totals by program', async () => {
    const t1 = await timesheetThing(t.ctx, ada.principal, MONDAY, undefined);
    const dropped = t1.text.replace(/ {2}- day: "?2026-11-17"?\n {4}category: leave[\s\S]*?(?=\n {2}- |\nsuggested|\nsheet)/, '');
    expect(await adaAgent.call('vantage_write', { writes: [{ address: `timesheet/${MONDAY}`, text: dropped }] })).toContain('took back the leave time');
    await replacePlanned(t.ctx.db, ada.principal.orgId, SUNDAY, addDays(SUNDAY, 7), [{ userId: ada.principal.userId, day: MONDAY, project: 'Storefront rebuild', task: 'Build', hours: 8 }]);
    const t2 = await sheetOf(t.ctx, ada.principal, ada.principal.userId, weekDays(SUNDAY));
    expect(t2.rows.map((r) => [r.line?.task, r.total, r.plannedTotal])).toEqual([['Build', 10, 8]]);
    const month = await adaAgent.call('vantage_outline', { address: 'timesheet/2026-11' });
    expect(month).toContain('by program  Storefront 10');
  });

  test('the page draws the week by charge line with its entries; another person reads it shut; a month draws its days', async () => {
    const week = (await pageModel(t, `/time/${MONDAY}`, ada.headers, 'time')).view;
    expect([week.week, week.open, week.total, week.copy.length]).toEqual([SUNDAY, true, '10', 4]);
    const line = week.lines[0]!;
    expect([line.name, line.task, line.ids, line.total, line.plannedTotal]).toEqual(['Storefront rebuild', 'Build / 4000', 'P-100, Engineering', '10', '8']);
    expect(line.entries.map((e) => e.item ?? `${e.label} on ${e.program}`).sort()).toEqual(['Meetings on storefront', 'SW-1', 'SW-2']);
    const sw1 = line.entries.find((e) => e.item === 'SW-1')!;
    expect(sw1.cells[1]).toEqual({ hours: '6', note: 'cart totals', line: 'storefront/build' });
    expect(week.days[1]).toMatchObject({ day: MONDAY, weekday: 'Mon', short: true, logged: '7', expected: '8' });
    const theirs = (await pageModel(t, `/time/${MONDAY}?person=ada%40example.com`, root, 'time')).view;
    expect([theirs.open, theirs.copy.length, theirs.add, theirs.nav.later]).toEqual([false, 0, undefined, `/time/${addDays(SUNDAY, 7)}?person=ada%40example.com`]);
    const month = (await pageModel(t, '/time/2026-11', ada.headers, 'time')).view;
    expect([month.week, month.days.length, month.lead, month.hrefs[0], month.days[0]!.logged]).toEqual([undefined, 30, 0, '/time/2026-11-01', '']);
  });

  test('time joins the daily counts on the day it names', async () => {
    await refreshFacts(t.ctx.db, ada.principal.orgId);
    const facts = await t.ctx.db.query<{ day: string; value: number; item_id: string | null; ref: string }>("select to_char(day, 'YYYY-MM-DD') as day, value, item_id, ref from work_facts where fact = 'time' order by day, value desc");
    expect(facts.map((x) => [x.day, x.value, x.item_id ? 'item' : x.ref])).toEqual([
      [MONDAY, 6, 'item'],
      [MONDAY, 1, 'meetings'],
      [addDays(MONDAY, 1), 3, 'item'],
    ]);
  });

  test('copy from week fills the days of another week that hold nothing for the same line', async () => {
    const next = addDays(MONDAY, 7);
    const said = await copyWeek(t.ctx, ada.principal, MONDAY, next);
    expect(said).toHaveLength(3);
    expect((await sheetOf(t.ctx, ada.principal, ada.principal.userId, weekDays(weekOf(next)))).total).toBe(10);
    expect(await copyWeek(t.ctx, ada.principal, MONDAY, next)).toEqual([]);
  });

  test('holding an item in an active state suggests time; an agent\'s claim suggests none', async () => {
    await hold(t.ctx, ada.principal, 'SW-3', 'me', undefined);
    await move(t.ctx, ada.principal, 'SW-3', { to: 'doing' }, undefined);
    const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const viaAgent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
    await put(t.ctx, ada.principal, { item: 'SW-2', delegate: true }, undefined);
    // The agent starts it, so its run claims it and no person holds it (VAN-3136).
    await move(t.ctx, viaAgent, 'SW-2', { to: 'doing' }, undefined);
    await claim(t.ctx, viaAgent, 'SW-2', 20, undefined);
    const later = Date.now() + 2 * 3_600_000;
    const today = dayOf(later);
    // The holds are made now, which may be a weekend; a day that expects no hours suggests none, so every day expects some here.
    const weekend = (from: string, to: string): Promise<string> => admin.call('vantage_patch', { edits: [{ address: 'time', old: `sun: ${from}`, new: `sun: ${to}` }, { address: 'time', old: `sat: ${from}`, new: `sat: ${to}` }] });
    expect(await weekend('0', '8')).toContain('saved time');
    try {
      const s = await sheetOf(t.ctx, ada.principal, ada.principal.userId, weekDays(weekOf(today)), later);
      expect(s.suggestions.map((x) => x.item)).toContain('SW-3');
      expect(s.suggestions.map((x) => x.item)).not.toContain('SW-2');
    } finally {
      await weekend('8', '0');
    }
  });

  test('the spans an item was held active fold from its log', () => {
    const at = (h: number): Date => new Date(Date.UTC(2026, 10, 16, h));
    const rows = [
      { item_id: 'i', key: 'SW-9', title: 'x', type: 'created' as const, at: at(0), agent_id: null, data: { class: 'not-started' } },
      { item_id: 'i', key: 'SW-9', title: 'x', type: 'held' as const, at: at(9), agent_id: null, data: { userId: 'u' } },
      { item_id: 'i', key: 'SW-9', title: 'x', type: 'moved' as const, at: at(10), agent_id: null, data: { class: 'in-progress' } },
      { item_id: 'i', key: 'SW-9', title: 'x', type: 'moved' as const, at: at(12), agent_id: null, data: { class: 'done' } },
      { item_id: 'i', key: 'SW-9', title: 'x', type: 'moved' as const, at: at(13), agent_id: null, data: { class: 'in-progress' } },
      { item_id: 'i', key: 'SW-9', title: 'x', type: 'released' as const, at: at(15), agent_id: null, data: { userId: 'u' } },
    ];
    expect(activeSpans(rows, 'u', at(23).getTime()).map(([a, b]) => [new Date(a).getUTCHours(), new Date(b).getUTCHours()])).toEqual([
      [10, 12],
      [13, 15],
    ]);
    // A hold another person made, or an agent made, is not the person's.
    expect(activeSpans(rows.map((r) => (r.type === 'held' ? { ...r, agent_id: 'agent-1' } : r)), 'u', at(23).getTime())).toEqual([]);
  });

  test('a claim renewed by beats is held to the end its release carries, or to its row while it lives (VAN-3121)', () => {
    const at = (h: number): Date => new Date(Date.UTC(2026, 10, 16, h));
    const hours = (spans: [number, number][]): number[][] => spans.map(([a, b]) => [new Date(a).getUTCHours(), new Date(b).getUTCHours()]);
    const claimed = [
      { type: 'moved' as const, at: at(8), agent_id: null, data: { class: 'in-progress' } },
      { type: 'claimed' as const, at: at(9), agent_id: null, data: { userId: 'u', until: at(10).toISOString() } },
    ];
    // Beats kept it to 14:00 and the release says so; the claim never ran out at 10:00.
    expect(hours(activeSpans([...claimed, { type: 'released' as const, at: at(14), agent_id: null, data: { userId: 'u', until: at(14).toISOString() } }], 'u', at(23).getTime()))).toEqual([[9, 14]]);
    // Still held: its row's end, past the claim's first end.
    expect(hours(activeSpans(claimed, 'u', at(23).getTime(), at(16).getTime()))).toEqual([[9, 16]]);
    // A claim nobody renewed still ends where it was taken to.
    expect(hours(activeSpans(claimed, 'u', at(23).getTime()))).toEqual([[9, 10]]);
  });
});
