/**
 * The timesheet page (VAN-3095) at /time/<period>: a week the time
 * system's own way, one row per charge line (project, task, code, project
 * id, service item) with hours for each day Sunday to Saturday and totals,
 * the items and categories under each line as rows a person edits, planned
 * time beside logged, the hours each day expects with the short days
 * marked, what Vantage suggests from what the person held, copy from week,
 * and totals by program, and where its submission stands (VAN-3096),
 * with the act that submits it. A month shows its days, its lines, and its
 * programs. It is what `timesheet/<period>` answers, as the app draws it.
 */
import type { SheetThing } from '../time/text.ts';
import { periodText } from '../time/text.ts';
import { addDays, hoursText, rowName, weekOf, type Sheet, type SheetRow } from '../time/sheet.ts';
import type { Logged } from '../time/log.ts';
import { clockOf } from '../day.ts';

/** The states that keep a week's cells shut: it waits on the time system, or the time system took it. */
const SHUT = ['submitted', 'accepted', 'approved'];

const STATE_WORDS: Readonly<Record<string, string>> = { submitted: 'Submitted, waiting for the time system', accepted: 'Accepted by the time system, waiting for approval', approved: 'Approved', rejected: 'Rejected' };

const h = (n: number): string => (n ? hoursText(n) : '');
const at = (d: string): Date => new Date(`${d}T12:00:00Z`);
const longDay = (d: string): string => at(d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Where the page for a period is, with the person when it is not the reader's own. */
export const timeHref = (period: string, person?: string): string => `/time/${encodeURIComponent(period)}${person ? `?person=${encodeURIComponent(person)}` : ''}`;

export interface TimeView {
  readonly t: SheetThing;
  /** The reader's own sheet, so its cells take changes. */
  readonly own: boolean;
  /** The organization sends weeks to its endpoint (VAN-3096). */
  readonly submitOn: boolean;
  /** The person's address, when it is someone else's sheet. */
  readonly person?: string;
  readonly today: string;
  /** The categories the organization defines, for adding a row. */
  readonly categories: readonly { readonly id: string; readonly name: string }[];
}

export interface TimeDay {
  readonly day: string;
  /** `Mon`, and the day of the month. */
  readonly weekday: string;
  readonly date: number;
  readonly long: string;
  readonly short: boolean;
  readonly today: boolean;
  /** Hours logged; a month leaves an empty day blank. */
  readonly logged: string;
  readonly expected: string;
}

/** One day's hours in an entry row: its text, and the charge line a change keeps. */
export interface TimeCell {
  readonly hours: string;
  readonly note?: string;
  readonly line?: string;
}

/** An item or a category under a charge line, a cell for each day. */
export interface TimeEntry {
  readonly item?: string;
  readonly title?: string;
  readonly category?: string;
  /** The category's name. */
  readonly label?: string;
  readonly program?: string;
  readonly cells: readonly TimeCell[];
  readonly total: string;
}

export interface TimeLine {
  readonly name: string;
  /** Lines the person may pick among, when an entry fits more than one and named none. */
  readonly pick?: readonly string[];
  readonly task?: string;
  readonly ids?: string;
  /** The program, for a month. */
  readonly program?: string;
  readonly hours: readonly string[];
  readonly planned: readonly string[];
  readonly total: string;
  readonly plannedTotal: string;
  readonly entries: readonly TimeEntry[];
}

export interface TimeStatus {
  readonly state: string;
  /** What the state means, or `Not submitted`. */
  readonly words: string;
  readonly reason?: string;
  readonly ref?: string;
  readonly history: readonly { readonly status: string; readonly at: string; readonly clock: string; readonly reason?: string }[];
  /** The submit button's words, when the reader may submit. */
  readonly act?: string;
}

export interface TimeSuggestion {
  readonly day: string;
  readonly long: string;
  readonly item: string;
  readonly title: string;
  readonly why: string;
  readonly hours: string;
}

export interface TimeModel {
  readonly address: string;
  readonly person: string;
  /** The week's Sunday, for a week; none for a month. */
  readonly week?: string;
  /** `Week of Sunday, Nov 15`, or `November 2026`. */
  readonly period: string;
  readonly total: string;
  readonly expectedTotal: string;
  readonly plannedTotal: string;
  readonly shortDays: number;
  /** The reader's own sheet and not shut, so its cells take changes. */
  readonly open: boolean;
  readonly nav: { readonly earlier: string; readonly now: string; readonly nowLabel: string; readonly later: string; readonly week: string; readonly month: string };
  readonly days: readonly TimeDay[];
  /** Blank days before the first, for a month's calendar. */
  readonly lead: number;
  readonly hrefs: readonly string[];
  readonly lines: readonly TimeLine[];
  readonly status?: TimeStatus;
  readonly suggestions: readonly TimeSuggestion[];
  /** Adding time: the day it starts on, and the categories beside an item. */
  readonly add?: { readonly day: string; readonly categories: readonly { readonly id: string; readonly name: string }[] };
  /** Earlier weeks to copy from. */
  readonly copy: readonly { readonly value: string; readonly label: string }[];
  readonly programs: readonly { readonly name: string; readonly hours: string; readonly share: number }[];
}

function entryOf(v: TimeView, r: SheetRow, slot: Logged, cells: readonly Logged[]): TimeEntry {
  const s = v.t.sheet;
  const who = slot.item ? { item: slot.item, title: slot.title ?? '' } : { category: slot.category!, label: s.categories.get(slot.category!) ?? slot.category!, ...(slot.program ? { program: slot.program } : {}) };
  const row = s.days.map((d): TimeCell => {
    const e = cells.find((x) => x.day === d);
    const line = e?.line ?? r.ref ?? '';
    return { hours: e ? hoursText(e.hours) : '', ...(e?.note ? { note: e.note } : {}), ...(line ? { line } : {}) };
  });
  return { ...who, cells: row, total: h(cells.reduce((a, e) => a + e.hours, 0)) };
}

function lineOf(v: TimeView, r: SheetRow): TimeLine {
  const s = v.t.sheet;
  const l = r.line;
  const slots = new Map<string, Logged[]>();
  for (const e of r.entries) {
    const k = e.item ?? `${e.category}/${e.program ?? ''}`;
    slots.set(k, [...(slots.get(k) ?? []), e]);
  }
  const task = [l?.task, l?.code].filter(Boolean).join(' / ');
  const ids = [l?.['project-id'], l?.['service-item']].filter(Boolean).join(', ');
  return {
    name: v.t.period.kind === 'week' ? (l?.project ?? rowName(r, s.categories)) : rowName(r, s.categories),
    ...(r.pick ? { pick: r.pick } : {}),
    ...(task ? { task } : {}),
    ...(ids ? { ids } : {}),
    ...(r.scopeName ? { program: r.scopeName } : {}),
    hours: r.hours.map(h),
    planned: r.planned.map(h),
    total: h(r.total),
    plannedTotal: h(r.plannedTotal),
    entries: [...slots.values()].map((cells) => entryOf(v, r, cells[0]!, cells)),
  };
}

function statusOf(v: TimeView): TimeStatus | undefined {
  const sub = v.t.submission;
  if (!sub && !v.submitOn) return undefined;
  const state = sub?.status ?? 'open';
  const can = v.own && v.submitOn && !SHUT.includes(state) && v.t.sheet.total > 0;
  const act = can ? { act: state === 'rejected' ? 'Submit again' : 'Submit week' } : {};
  if (!sub) return { state, words: 'Not submitted', reason: v.t.sheet.total ? `${hoursText(v.t.sheet.total)} h ready to send to the time system` : 'Log time first, then submit it', history: [], ...act };
  return {
    state,
    words: STATE_WORDS[state] ?? state,
    ...(sub.reason ? { reason: sub.reason } : {}),
    ...(sub.ref ? { ref: sub.ref } : {}),
    history: sub.history.map((x) => ({ status: x.status, at: x.at, clock: clockOf(x.at), ...(x.reason ? { reason: x.reason } : {}) })),
    ...act,
  };
}

function programsOf(s: Sheet): TimeModel['programs'] {
  const most = Math.max(...s.programs.map((x) => x.hours));
  return s.programs.map((x) => ({ name: x.name, hours: hoursText(x.hours), share: Math.round((x.hours / most) * 1000) / 10 }));
}

function monthStep(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export function timeModel(v: TimeView): TimeModel {
  const s = v.t.sheet;
  const pd = v.t.period;
  const week = pd.kind === 'week';
  const here = periodText(pd);
  const shut = SHUT.includes(v.t.submission?.status ?? '');
  const open = v.own && !shut;
  const href = (period: string): string => timeHref(period, v.person);
  return {
    address: v.t.address,
    person: s.person,
    ...(week ? { week: pd.start } : {}),
    period: week ? `Week of ${longDay(pd.start)}` : at(`${pd.month}-15`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    total: hoursText(s.total),
    expectedTotal: hoursText(s.expectedTotal),
    plannedTotal: h(s.plannedTotal),
    shortDays: s.short.filter(Boolean).length,
    open,
    nav: {
      earlier: href(week ? addDays(pd.start, -7) : monthStep(pd.month, -1)),
      now: href(week ? weekOf(v.today) : v.today.slice(0, 7)),
      nowLabel: week ? 'This week' : 'This month',
      later: href(week ? addDays(pd.start, 7) : monthStep(pd.month, 1)),
      week: href(week ? here : weekOf(`${pd.month}-01`)),
      month: href(week ? pd.start.slice(0, 7) : here),
    },
    days: s.days.map((d, i) => ({ day: d, weekday: at(d).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), date: at(d).getUTCDate(), long: longDay(d), short: s.short[i]!, today: d === v.today, logged: week ? hoursText(s.logged[i]!) : h(s.logged[i]!), expected: hoursText(s.expected[i] ?? 0) })),
    lead: week ? 0 : at(s.days[0]!).getUTCDay(),
    hrefs: week ? [] : s.days.map(href),
    lines: s.rows.map((r) => lineOf(v, r)),
    ...(week ? (statusOf(v) ? { status: statusOf(v)! } : {}) : {}),
    suggestions: week && open ? s.suggestions.map((x) => ({ day: x.day, long: longDay(x.day), item: x.item, title: x.title, why: `held active ${Math.floor(x.minutes / 60)}h ${x.minutes % 60}m`, hours: hoursText(x.hours) })) : [],
    ...(week && open ? { add: { day: s.days.includes(v.today) ? v.today : s.days[1]!, categories: v.categories } } : {}),
    copy: week && v.own ? [1, 2, 3, 4].map((n) => addDays(pd.start, -7 * n)).map((d) => ({ value: d, label: `Week of ${longDay(d)}` })) : [],
    programs: s.programs.length ? programsOf(s) : [],
  };
}
