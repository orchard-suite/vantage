/**
 * Utilization, read (VAN-3097): hours charged over capacity, by person,
 * program, and week, for a zoom and a week or a month, beside the items
 * shipped in the same window. Everything is worked out when read from the
 * time system's rows:
 *
 * - A person is the hub's person the catalog gives their time system id,
 *   or the one their work email names (`timeUsers`).
 * - A charge line serves the program whose charge line at `time` names it
 *   (`programOf`); planned time, which the timesheet keeps by project and
 *   task, is placed the same way.
 * - Capacity is each working day's hours: the person's calendar where the
 *   time system gives one, otherwise the organization's expected hours at
 *   `time`, and never under what that day expects. A day the calendar
 *   names off holds none.
 * - A program's utilization is its hours over the capacity of the people
 *   who charged it in the window.
 *
 * A zoom reads the hours of the programs under it: a scope and every
 * scope under it, a workspace's program (or its owner scope), `~` the
 * programs of the reader's workspaces, and `estate` every hour, placed or
 * not. Hours by person open only as numbers about people do (VAN-3094).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { personReach, readsPeopleUnder, type PersonReach } from '../authz.ts';
import { badRequest } from '../http.ts';
import { dayOf } from '../day.ts';
import { weekStart } from '../insights/work-facts.ts';
import { refreshFacts } from '../analytics/count.ts';
import { factsWhere, type Zoom } from '../analytics/read.ts';
import { expectedOn, timeSetting, type TimeSetting } from './settings.ts';
import { programOf } from './charge.ts';
import { timeUsers } from './system.ts';

/** The most rows a breakdown shows in the whole answer; its part reads up to PART_ROWS. */
export const TIME_ROWS = 10;
export const TIME_PART_ROWS = 100;
export const TIME_PARTS = ['people', 'programs'] as const;
export type TimePart = (typeof TIME_PARTS)[number];

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const nextMonth = (m: string): string => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 7);

/** The window read: a week from its Monday, or a month. */
export interface Window {
  readonly kind: 'week' | 'month';
  /** The first day, and the day after the last. */
  readonly from: string;
  readonly to: string;
  readonly part?: TimePart;
}

/** The part of an address: `week:YYYY-MM-DD` or `month:YYYY-MM`, and one breakdown, comma separated; the month under way when it names none. */
export function windowOf(part: string | undefined, now = new Date()): Window {
  let w: Omit<Window, 'part'> = { kind: 'month', from: `${dayOf(now).slice(0, 7)}-01`, to: `${nextMonth(dayOf(now).slice(0, 7))}-01` };
  let only: TimePart | undefined;
  for (const bit of (part ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const week = /^week:(\d{4}-\d{2}-\d{2})$/.exec(bit);
    const month = /^month:(\d{4}-\d{2})$/.exec(bit);
    if (week && !Number.isNaN(Date.parse(`${week[1]}T00:00:00Z`))) w = { kind: 'week', from: weekStart(week[1]!), to: addDays(weekStart(week[1]!), 7) };
    else if (month && Number(month[1]!.slice(5)) >= 1 && Number(month[1]!.slice(5)) <= 12) w = { kind: 'month', from: `${month[1]}-01`, to: `${nextMonth(month[1]!)}-01` };
    else if ((TIME_PARTS as readonly string[]).includes(bit)) only = bit as TimePart;
    else throw badRequest(`${bit} is not a part of utilization; name week:YYYY-MM-DD or month:YYYY-MM, and one of ${TIME_PARTS.join(', ')}, comma separated`);
  }
  return { ...w, ...(only ? { part: only } : {}) };
}

/** The window as a part again, for the calls an answer names. */
export const windowPart = (w: Window, over: { readonly from?: string; readonly part?: TimePart | null } = {}): string => {
  const from = over.from ?? w.from;
  const part = over.part === null ? undefined : (over.part ?? w.part);
  return [w.kind === 'week' ? `week:${from}` : `month:${from.slice(0, 7)}`, ...(part ? [part] : [])].join(',');
};

/** The window before or after. */
export const besideWindow = (w: Window, step: -1 | 1): string => (w.kind === 'week' ? addDays(w.from, 7 * step) : step === 1 ? w.to : `${new Date(Date.UTC(Number(w.from.slice(0, 4)), Number(w.from.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10)}`);

/** Hours against capacity. */
export interface Use {
  readonly hours: number;
  readonly planned: number;
  readonly capacity: number;
  /** Hours over capacity; null when there is no capacity. */
  readonly utilization: number | null;
}

export interface PersonUse extends Use {
  readonly name: string;
  readonly userId: string | null;
}

export interface ProgramUse extends Use {
  readonly id: string | null;
  readonly name: string;
  /** How many people charged it in the window. */
  readonly people: number;
}

export interface TimeAnswer {
  readonly zoom: Zoom;
  readonly window: Window;
  readonly totals: Use & { readonly people: number };
  readonly people: readonly PersonUse[];
  readonly programs: readonly ProgramUse[];
  readonly weeks: readonly (Use & { readonly from: string })[];
  /** Items shipped in the zoom in the window: the work delivered beside the hours. */
  readonly shipped: number;
  /** Hours on charge lines no program lists, in the zoom `estate` only. */
  readonly unplaced: number;
  readonly sizes: Readonly<Record<TimePart, number>>;
  readonly reach: PersonReach;
  /** The time systems read, and when each was last read. */
  readonly sources: readonly { readonly system: string; readonly readAt: Date }[];
}

const use = (hours: number, planned: number, capacity: number): Use => ({ hours: round(hours), planned: round(planned), capacity: round(capacity), utilization: capacity > 0 ? hours / capacity : null });
const round = (n: number): number => Math.round(n * 10) / 10;

/** One row of hours, by person, program, and day: charged from the time system, or planned. */
interface Spent {
  /** The hub's person, or the time system's `source|id` when no one in the hub is them. */
  readonly key: string;
  readonly userId: string | null;
  readonly program: string | null;
  readonly day: string;
  readonly hours: number;
  readonly planned: number;
}

interface CalendarRow { hours_per_day: number; workdays: number[]; non_working: string[] }

/** The scopes a zoom reads hours for; undefined for every hour. */
async function zoomScopes(ctx: AppContext, p: Principal, z: Zoom): Promise<Set<string> | undefined> {
  if (z.kind === 'estate') return undefined;
  const roots = z.scope ? [z.scope] : (await ctx.dbRead.query<{ s: string | null }>('select coalesce(program, scope) as s from workspaces where id = any($1::text[])', [[...z.workspaces]])).flatMap((r) => (r.s ? [r.s] : []));
  if (z.kind === 'workspace') return new Set(roots);
  const tree = await ctx.dbRead.query<{ id: string; parent: string | null }>('select id, parent from scopes where org_id = $1', [p.orgId]);
  const out = new Set<string>(roots);
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of tree) if (s.parent && out.has(s.parent) && !out.has(s.id)) out.add(s.id), (grew = true);
  }
  return out;
}

/** A person's capacity over the days: their calendar's working days less its days off, else the organization's expected hours, a working day never under what it expects. */
function capacityOf(days: readonly string[], cal: CalendarRow | undefined, setting: TimeSetting): number {
  let n = 0;
  for (const d of days) {
    const expected = expectedOn(setting, d);
    if (!cal) n += expected;
    else if (cal.workdays.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) && !cal.non_working.includes(d)) n += Math.max(Number(cal.hours_per_day), expected);
  }
  return n;
}

/** The hours, capacity, and shipped work of a zoom in a window, worked out from the time system's rows. */
export async function utilizationOf(ctx: AppContext, p: Principal, z: Zoom, w: Window): Promise<TimeAnswer> {
  const org = p.orgId;
  const setting = await timeSetting(ctx.dbRead, org);
  const sources = await ctx.dbRead.query<{ system: string; read_at: Date }>('select system, read_at from time_sources where org_id = $1 order by system', [org]);
  const users = await timeUsers(ctx.dbRead, org);
  const people = await ctx.dbRead.query<{ source_id: string; id: string; name: string; calendar: string | null }>('select source_id, id, name, calendar from time_people where org_id = $1', [org]);
  const calendars = new Map((await ctx.dbRead.query<CalendarRow & { source_id: string; id: string }>('select source_id, id, hours_per_day, workdays, non_working from time_calendars where org_id = $1', [org])).map((c) => [`${c.source_id}|${c.id}`, c]));
  const lines = new Map((await ctx.dbRead.query<{ source_id: string; id: string; project_id: string; project_name: string | null; task_name: string | null; task_code: string | null; service_item: string | null }>('select source_id, id, project_id, project_name, task_name, task_code, service_item from time_lines where org_id = $1', [org])).map((l) => [`${l.source_id}|${l.id}`, l]));
  const userNames = new Map((await ctx.dbRead.query<{ id: string; label: string }>('select id, coalesce(display_name, email, subject) as label from users where org_id = $1', [org])).map((u) => [u.id, u.label]));
  // Each person by the key their hours sum under: the hub's person where there is one, with the name and calendar the time system gives.
  const who = new Map<string, { name: string; calendar?: CalendarRow }>();
  for (const x of people) {
    const key = users.get(`${x.source_id}|${x.id}`) ?? `${x.source_id}|${x.id}`;
    const cal = x.calendar ? calendars.get(`${x.source_id}|${x.calendar}`) : undefined;
    who.set(key, { name: x.name, ...(cal ? { calendar: cal } : {}) });
  }
  const charged = await ctx.dbRead.query<{ source_id: string; person: string; line: string; day: string; hours: number }>("select source_id, person, line, to_char(day, 'YYYY-MM-DD') as day, hours from time_hours where org_id = $1 and day >= $2::date and day < $3::date", [org, w.from, w.to]);
  const planned = await ctx.dbRead.query<{ user_id: string; day: string; project: string; task: string; hours: number }>("select user_id, to_char(day, 'YYYY-MM-DD') as day, project, task, hours from time_planned where org_id = $1 and day >= $2::date and day < $3::date", [org, w.from, w.to]);
  const all: Spent[] = [
    ...charged.map((r): Spent => {
      const l = lines.get(`${r.source_id}|${r.line}`);
      const userId = users.get(`${r.source_id}|${r.person}`) ?? null;
      return { key: userId ?? `${r.source_id}|${r.person}`, userId, program: l ? programOf(setting, { projectId: l.project_id, projectName: l.project_name, taskName: l.task_name, taskCode: l.task_code, serviceItem: l.service_item }, r.day) : null, day: r.day, hours: Number(r.hours), planned: 0 };
    }),
    ...planned.map((r): Spent => ({ key: r.user_id, userId: r.user_id, program: programOf(setting, { projectId: r.project, projectName: r.project, taskName: r.task || null }, r.day), day: r.day, hours: 0, planned: Number(r.hours) })),
  ];
  const scopes = await zoomScopes(ctx, p, z);
  const inZoom = all.filter((r) => !scopes || scopes.has(r.program ?? ''));
  const days = Array.from({ length: Math.round((Date.parse(w.to) - Date.parse(w.from)) / DAY_MS) }, (_, i) => addDays(w.from, i));
  const cap = (key: string, within: readonly string[] = days): number => capacityOf(within, who.get(key)?.calendar, setting);
  const sum = (xs: readonly Spent[]): { hours: number; planned: number } => ({ hours: xs.reduce((n, r) => n + r.hours, 0), planned: xs.reduce((n, r) => n + r.planned, 0) });
  const useOf = (xs: readonly Spent[], capacity: number): Use => {
    const s = sum(xs);
    return use(s.hours, s.planned, capacity);
  };
  const group = <K>(xs: readonly Spent[], by: (r: Spent) => K): Map<K, Spent[]> => xs.reduce((m, r) => m.set(by(r), [...(m.get(by(r)) ?? []), r]), new Map<K, Spent[]>());
  const byPerson = group(inZoom, (r) => r.key);
  // A scope's hours belong to its programs, not its workspaces: a grant on the scope or above opens them.
  const reach = z.scope && (await readsPeopleUnder(ctx.dbRead, p, z.scope)) ? { everyone: true, workspaces: [...z.workspaces], people: [] } : await personReach(ctx.dbRead, p, z.workspaces);
  const shownPeople = [...byPerson.entries()]
    .filter(([, xs]) => reach.everyone || reach.people.includes(xs[0]!.userId ?? ''))
    .map(([key, xs]): PersonUse => ({ name: who.get(key)?.name ?? userNames.get(key) ?? 'a person', userId: xs[0]!.userId, ...useOf(xs, cap(key)) }))
    .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  const scopeNames = new Map((await ctx.dbRead.query<{ id: string; name: string }>('select id, name from scopes where org_id = $1', [org])).map((s) => [s.id, s.name]));
  const programs = [...group(inZoom, (r) => r.program).entries()]
    .map(([id, xs]): ProgramUse => {
      const keys = [...new Set(xs.map((r) => r.key))];
      return { id, name: id ? (scopeNames.get(id) ?? id) : 'no program', people: keys.length, ...useOf(xs, keys.reduce((n, k) => n + cap(k), 0)) };
    })
    .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  const weeks: (Use & { from: string })[] = [];
  for (let from = weekStart(w.from); from < w.to; from = addDays(from, 7)) {
    const within = days.filter((d) => d >= from && d < addDays(from, 7));
    const xs = inZoom.filter((r) => r.day >= from && r.day < addDays(from, 7));
    weeks.push({ from, ...useOf(xs, [...group(xs, (r) => r.key).keys()].reduce((n, k) => n + cap(k, within), 0)) });
  }
  await refreshFacts(ctx.db, org);
  const f = factsWhere(p, z, { mine: false }, 3);
  const shipped = Number((await ctx.dbRead.query<{ n: string }>(`select count(*) as n from work_facts f where f.fact = 'shipped' and f.day >= $1::date and f.day < $2::date and ${f.sql}`, [w.from, w.to, ...f.params]))[0]?.n ?? 0);
  const cut = <T>(xs: readonly T[], b: TimePart): T[] => xs.slice(0, w.part === b ? TIME_PART_ROWS : TIME_ROWS);
  return {
    zoom: z,
    window: w,
    totals: { people: byPerson.size, ...useOf(inZoom, [...byPerson.keys()].reduce((n, k) => n + cap(k), 0)) },
    people: cut(shownPeople, 'people'),
    programs: cut(programs, 'programs'),
    weeks,
    shipped,
    unplaced: round(scopes ? 0 : sum(inZoom.filter((r) => !r.program)).hours),
    sizes: { people: shownPeople.length, programs: programs.length },
    reach,
    sources: sources.map((s) => ({ system: s.system, readAt: s.read_at })),
  };
}
