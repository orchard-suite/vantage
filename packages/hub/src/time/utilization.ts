/**
 * Utilization, read (VAN-3097): hours charged over capacity, by person,
 * program, and week, for a zoom and a week or a month, beside the items
 * shipped in the same window. Everything is worked out when read from the
 * time system's rows:
 *
 * - A person is the hub's person the catalog gives their time system id,
 *   or the one their work email names.
 * - A charge line serves the program whose `charge_lines` profile field
 *   lists its project id, or its project id and task code as
 *   `PRJ-1042/DEV`, the task code first.
 * - Capacity is each working day's hours: the person's calendar where the
 *   time system gives one, otherwise the organization's expected hours,
 *   and never under the expected hours on a working day. A day the
 *   calendar names off holds none.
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

/** The profile field a program lists its charge lines in. */
export const CHARGE_LINES = 'charge_lines';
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

interface HourRow { source_id: string; kind: 'actual' | 'planned'; person: string; line: string; day: string; hours: number }
interface PersonRow { source_id: string; id: string; name: string; email: string | null; calendar: string | null }
interface CalendarRow { source_id: string; id: string; hours_per_day: number; workdays: number[]; non_working: string[] }
interface LineRow { source_id: string; id: string; project_id: string; task_code: string | null }
interface SourceRow { source_id: string; system: string; hours_per_day: number; workdays: number[]; read_at: Date }

/** Each charge line's program: the scope whose charge lines list its project and task code, then its project. */
export async function programsOfLines(ctx: AppContext, orgId: string, lines: readonly Pick<LineRow, 'source_id' | 'id' | 'project_id' | 'task_code'>[]): Promise<Map<string, string>> {
  const scopes = await ctx.dbRead.query<{ id: string; listed: string }>(`select id, profile ->> '${CHARGE_LINES}' as listed from scopes where org_id = $1 and profile ? '${CHARGE_LINES}'`, [orgId]);
  const owner = new Map<string, string>();
  for (const s of scopes) for (const e of s.listed.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) if (!owner.has(e)) owner.set(e, s.id);
  const out = new Map<string, string>();
  for (const l of lines) {
    const p = owner.get(`${l.project_id}/${l.task_code ?? ''}`.toLowerCase()) ?? owner.get(l.project_id.toLowerCase());
    if (p) out.set(`${l.source_id}|${l.id}`, p);
  }
  return out;
}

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

/** A person's capacity over the days, from their calendar or the expected hours, never under the expected hours on a working day. */
function capacityOf(days: readonly string[], cal: CalendarRow | undefined, src: SourceRow): number {
  let n = 0;
  for (const d of days) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (cal ? !cal.workdays.includes(wd) || cal.non_working.includes(d) : !src.workdays.includes(wd)) continue;
    n += Math.max(cal ? Number(cal.hours_per_day) : 0, Number(src.hours_per_day));
  }
  return n;
}

/** The hours, capacity, and shipped work of a zoom in a window, worked out from the time system's rows. */
export async function utilizationOf(ctx: AppContext, p: Principal, z: Zoom, w: Window): Promise<TimeAnswer> {
  const org = p.orgId;
  const sources = await ctx.dbRead.query<SourceRow>('select source_id, system, hours_per_day, workdays, read_at from time_sources where org_id = $1', [org]);
  const bySource = new Map(sources.map((s) => [s.source_id, s]));
  const rows = (await ctx.dbRead.query<HourRow>("select source_id, kind, person, line, to_char(day, 'YYYY-MM-DD') as day, hours from time_hours where org_id = $1 and day >= $2::date and day < $3::date", [org, w.from, w.to])).filter((r) => bySource.has(r.source_id));
  const lines = await ctx.dbRead.query<LineRow>('select source_id, id, project_id, task_code from time_lines where org_id = $1', [org]);
  const programOf = await programsOfLines(ctx, org, lines);
  const scopes = await zoomScopes(ctx, p, z);
  const inZoom = rows.filter((r) => !scopes || scopes.has(programOf.get(`${r.source_id}|${r.line}`) ?? ''));
  // People: the catalog's time system id first, then the work email.
  const people = await ctx.dbRead.query<PersonRow>('select source_id, id, name, email, calendar from time_people where org_id = $1', [org]);
  const ids = new Map((await ctx.dbRead.query<{ time_id: string; user_id: string }>('select time_id, user_id from person_time_ids where org_id = $1', [org])).map((r) => [r.time_id, r.user_id]));
  const emails = new Map((await ctx.dbRead.query<{ address: string; user_id: string }>('select a.address, a.user_id from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and u.disabled_at is null and a.address = any($2::text[])', [org, people.flatMap((x) => (x.email ? [x.email] : []))])).map((r) => [r.address, r.user_id]));
  const personOf = new Map(people.map((x) => [`${x.source_id}|${x.id}`, x]));
  const userOf = (key: string): string | null => {
    const x = personOf.get(key);
    return ids.get(key.slice(key.indexOf('|') + 1)) ?? (x?.email ? (emails.get(x.email) ?? null) : null);
  };
  const calendars = new Map((await ctx.dbRead.query<CalendarRow>('select source_id, id, hours_per_day, workdays, non_working from time_calendars where org_id = $1', [org])).map((c) => [`${c.source_id}|${c.id}`, c]));
  const days = Array.from({ length: Math.round((Date.parse(w.to) - Date.parse(w.from)) / DAY_MS) }, (_, i) => addDays(w.from, i));
  const cap = (key: string, within: readonly string[] = days): number => {
    const x = personOf.get(key);
    return capacityOf(within, x?.calendar ? calendars.get(`${x.source_id}|${x.calendar}`) : undefined, bySource.get(key.slice(0, key.indexOf('|')))!);
  };
  const sum = (xs: readonly HourRow[], kind: HourRow['kind']): number => xs.reduce((n, r) => n + (r.kind === kind ? Number(r.hours) : 0), 0);
  const keyOf = (r: HourRow): string => `${r.source_id}|${r.person}`;
  const group = <K>(xs: readonly HourRow[], by: (r: HourRow) => K): Map<K, HourRow[]> => xs.reduce((m, r) => m.set(by(r), [...(m.get(by(r)) ?? []), r]), new Map<K, HourRow[]>());
  const charged = group(inZoom, keyOf);
  // A scope's hours belong to its programs, not its workspaces: a grant on the scope or above opens them.
  const reach = z.scope && (await readsPeopleUnder(ctx.dbRead, p, z.scope)) ? { everyone: true, workspaces: [...z.workspaces], people: [] } : await personReach(ctx.dbRead, p, z.workspaces);
  const seen = (key: string): boolean => reach.everyone || reach.people.includes(userOf(key) ?? '');
  const shownPeople = [...charged.entries()]
    .filter(([key]) => seen(key))
    .map(([key, xs]): PersonUse => ({ name: personOf.get(key)?.name ?? 'a person', userId: userOf(key), ...use(sum(xs, 'actual'), sum(xs, 'planned'), cap(key)) }))
    .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  const scopeNames = new Map((await ctx.dbRead.query<{ id: string; name: string }>('select id, name from scopes where org_id = $1', [org])).map((s) => [s.id, s.name]));
  const programs = [...group(inZoom, (r) => programOf.get(`${r.source_id}|${r.line}`) ?? null).entries()]
    .map(([id, xs]): ProgramUse => {
      const who = [...new Set(xs.map(keyOf))];
      return { id, name: id ? (scopeNames.get(id) ?? id) : 'no program', people: who.length, ...use(sum(xs, 'actual'), sum(xs, 'planned'), who.reduce((n, k) => n + cap(k), 0)) };
    })
    .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  const weeks: (Use & { from: string })[] = [];
  for (let from = weekStart(w.from); from < w.to; from = addDays(from, 7)) {
    const within = days.filter((d) => d >= from && d < addDays(from, 7));
    const xs = inZoom.filter((r) => r.day >= from && r.day < addDays(from, 7));
    weeks.push({ from, ...use(sum(xs, 'actual'), sum(xs, 'planned'), [...group(xs, keyOf).keys()].reduce((n, k) => n + cap(k, within), 0)) });
  }
  await refreshFacts(ctx.db, org);
  const f = factsWhere(p, z, { mine: false }, 3);
  const shipped = Number((await ctx.dbRead.query<{ n: string }>(`select count(*) as n from work_facts f where f.fact = 'shipped' and f.day >= $1::date and f.day < $2::date and ${f.sql}`, [w.from, w.to, ...f.params]))[0]?.n ?? 0);
  const cut = <T>(xs: readonly T[], b: TimePart): T[] => xs.slice(0, w.part === b ? TIME_PART_ROWS : TIME_ROWS);
  return {
    zoom: z,
    window: w,
    totals: { people: charged.size, ...use(sum(inZoom, 'actual'), sum(inZoom, 'planned'), [...charged.keys()].reduce((n, k) => n + cap(k), 0)) },
    people: cut(shownPeople, 'people'),
    programs: cut(programs, 'programs'),
    weeks,
    shipped,
    unplaced: round(scopes ? 0 : sum(inZoom.filter((r) => !programOf.has(`${r.source_id}|${r.line}`)), 'actual')),
    sizes: { people: shownPeople.length, programs: programs.length },
    reach,
    sources: sources.map((s) => ({ system: s.system, readAt: s.read_at })),
  };
}
