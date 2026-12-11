/**
 * A person's timesheet (VAN-3095), in the time system's own shape: one row
 * per charge line with hours for each day and totals, the hours each day
 * expects and the days that fall short, planned time beside logged time,
 * totals by program, and what Vantage suggests from what the person held.
 * A week runs Sunday to Saturday; a month is its days. Hours about a person
 * show whole to that person, their manager, Platform admins, and org readers; a
 * holder of an analytics grant reads the entries in the workspaces and
 * under the scopes the grant covers (VAN-3094).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, forbidden } from '../http.ts';
import { peopleReach, readerOf } from '../authz.ts';
import { dayOf } from '../day.ts';
import { personByAddress } from '../auth/people.ts';
import { scopeNamed } from '../scopes/repo.ts';
import { entriesOf, type Logged } from './log.ts';
import { LineFinder } from './lines.ts';
import { plannedOf } from './planned.ts';
import { expectedOn, timeSetting, type LineFields } from './settings.ts';
import { suggestions, type Suggestion } from './suggest.ts';

const DAY_MS = 86_400_000;
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The Sunday a day's week starts on. */
export const weekOf = (day: string): string => addDays(day, -new Date(`${day}T12:00:00Z`).getUTCDay());

/** The seven days of the week that starts on `sunday`. */
export const weekDays = (sunday: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(sunday, i));

/** The days of a month, YYYY-MM. */
export function monthDays(month: string): string[] {
  const out: string[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) out.push(d);
  return out;
}

/** Hours read as a person writes them: 7.5, never 7.50. */
export const hoursText = (h: number): string => String(Math.round(h * 100) / 100);

export interface SheetRow {
  readonly key: string;
  readonly kind: 'line' | 'category' | 'none';
  readonly scope: string | null;
  readonly scopeName: string | null;
  readonly line: LineFields | null;
  /** A program line's `<scope>/<id>`. */
  readonly ref: string | null;
  readonly category?: string;
  readonly hours: readonly number[];
  readonly planned: readonly number[];
  readonly total: number;
  readonly plannedTotal: number;
  readonly entries: readonly Logged[];
  /** Lines the person may pick among, when an entry in it fits more than one and named none. */
  readonly pick?: readonly string[];
}

export interface Sheet {
  readonly userId: string;
  readonly person: string;
  readonly days: readonly string[];
  readonly expected: readonly number[];
  readonly logged: readonly number[];
  /** A day before today that logged less than it expects; today is still under way. */
  readonly short: readonly boolean[];
  readonly rows: readonly SheetRow[];
  readonly entries: readonly Logged[];
  readonly suggestions: readonly Suggestion[];
  readonly programs: readonly { readonly scope: string | null; readonly name: string; readonly hours: number }[];
  readonly total: number;
  readonly expectedTotal: number;
  readonly plannedTotal: number;
  readonly categories: ReadonlyMap<string, string>;
}

/** What of a person's hours the caller reads: all of them, the entries their analytics grants cover, or none. */
export type TimeReach = 'all' | { readonly workspaces: ReadonlySet<string>; readonly scopes: ReadonlySet<string> } | undefined;

export async function timeReachOf(ctx: AppContext, p: Principal, userId: string): Promise<TimeReach> {
  const r = await peopleReach(ctx.dbRead, readerOf(p));
  if (r.estate || r.people.includes(userId)) return 'all';
  return r.workspaces.length || r.scopes.length ? { workspaces: new Set(r.workspaces), scopes: new Set(r.scopes) } : undefined;
}

/** Whether a reach covers one entry: its item's workspace, or a scope it is charged under. */
const covers = (reach: Exclude<TimeReach, undefined>, e: Logged): boolean =>
  reach === 'all' || (e.workspaceId !== undefined && reach.workspaces.has(e.workspaceId)) || [...(e.scopes ?? []), ...(e.program ? [e.program] : [])].some((s) => reach.scopes.has(s));

/** The person a timesheet address names: the caller with none, or a person by address the caller may read. */
export async function sheetPerson(ctx: AppContext, p: Principal, who: string | undefined): Promise<string> {
  if (!who) return p.userId;
  const id = await personByAddress(ctx.db, p.orgId, who);
  if (!id) throw new HttpError(404, `no person ${who} in this organization`);
  if (!(await timeReachOf(ctx, p, id))) throw forbidden(`a person's hours show to them, their manager, Platform admins, org readers, and holders of an analytics grant (VAN-3094); ${who}'s timesheet is not yours to read`);
  return id;
}

const sum = (xs: readonly number[]): number => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

/** A person's sheet over a run of days, with suggestions when the caller is that person. */
export async function sheetOf(ctx: AppContext, p: Principal, userId: string, days: readonly string[], now = Date.now()): Promise<Sheet> {
  const from = days[0]!;
  const to = addDays(days[days.length - 1]!, 1);
  const setting = await timeSetting(ctx.db, p.orgId);
  const reach = userId === p.userId ? 'all' : await timeReachOf(ctx, p, userId);
  if (!reach) throw forbidden(`a person's hours show to them, their manager, Platform admins, org readers, and holders of an analytics grant (VAN-3094)`);
  const [all, plans, person] = await Promise.all([entriesOf(ctx, p.orgId, userId, from, to), plannedOf(ctx.dbRead, p.orgId, userId, from, to), ctx.dbRead.query<{ label: string }>('select coalesce(email, display_name, subject) as label from users where id = $1', [userId])]);
  // A grant holder reads the entries their grants cover; planned time names no workspace, so it shows only to those who read it all.
  const entries = all.filter((e) => covers(reach, e));
  const planned = reach === 'all' ? plans : [];
  const at = new Map(days.map((d, i) => [d, i]));
  const finder = new LineFinder(ctx.dbRead, p.orgId, setting);
  const rows = new Map<string, { key: string; kind: SheetRow['kind']; scope: string | null; line: LineFields | null; ref: string | null; category?: string; hours: number[]; planned: number[]; entries: Logged[]; pick?: readonly string[] }>();
  const blank = (): number[] => days.map(() => 0);
  for (const e of entries) {
    const c = await finder.charge(e);
    let r = rows.get(c.key);
    if (!r) rows.set(c.key, (r = { key: c.key, kind: c.category ? 'category' : c.line ? 'line' : 'none', scope: c.scope, line: c.line, ref: c.ref, ...(c.category ? { category: c.category } : {}), hours: blank(), planned: blank(), entries: [] }));
    r.hours[at.get(e.day)!]! += e.hours;
    r.entries.push(e);
    if (c.pick) r.pick = c.pick;
  }
  // Planned time sits on the row of its line; a plan for a line nobody logged to has a row of its own.
  for (const pl of planned) {
    let r = [...rows.values()].find((x) => x.line?.project === pl.project && (x.line.task ?? '') === (pl.task ?? ''));
    if (!r) rows.set(`planned:${pl.project}/${pl.task ?? ''}`, (r = { key: `planned:${pl.project}/${pl.task ?? ''}`, kind: 'line', scope: null, line: { project: pl.project, ...(pl.task ? { task: pl.task } : {}) }, ref: null, hours: blank(), planned: blank(), entries: [] }));
    r.planned[at.get(pl.day)!]! += pl.hours;
  }
  const names = new Map<string, string>();
  for (const r of rows.values()) if (r.scope && !names.has(r.scope)) names.set(r.scope, (await scopeNamed(ctx.dbRead, p.orgId, r.scope))?.name ?? r.scope);
  const expected = days.map((d) => expectedOn(setting, d));
  const logged = days.map((_, i) => sum([...rows.values()].map((r) => r.hours[i]!)));
  const today = dayOf(now);
  const byDay = new Map(days.map((d) => [d, { total: logged[at.get(d)!]!, items: new Set(entries.filter((e) => e.day === d && e.item).map((e) => e.item!)) }]));
  const suggested = p.userId === userId ? await suggestions(ctx.dbRead, p.orgId, userId, days, expected, byDay, now) : [];
  const done: SheetRow[] = [...rows.values()]
    .map((r) => ({ ...r, scopeName: r.scope ? (names.get(r.scope) ?? r.scope) : null, total: sum(r.hours), plannedTotal: sum(r.planned) }))
    .sort((a, b) => (a.kind === 'none' ? 1 : 0) - (b.kind === 'none' ? 1 : 0) || (a.line?.project ?? a.category ?? '').localeCompare(b.line?.project ?? b.category ?? '') || (a.line?.task ?? '').localeCompare(b.line?.task ?? ''));
  const programs = new Map<string, { scope: string | null; name: string; hours: number }>();
  for (const r of done) {
    const k = r.scope ?? '';
    const name = r.scope ? (names.get(r.scope) ?? r.scope) : 'No program';
    programs.set(k, { scope: r.scope, name, hours: Math.round(((programs.get(k)?.hours ?? 0) + r.total) * 100) / 100 });
  }
  return {
    userId,
    person: person[0]?.label ?? 'a person',
    days,
    expected,
    logged,
    short: days.map((d, i) => d < today && logged[i]! < expected[i]!),
    rows: done,
    entries,
    suggestions: suggested,
    programs: [...programs.values()].filter((x) => x.hours > 0).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name)),
    total: sum(logged),
    expectedTotal: sum(expected),
    plannedTotal: sum(done.map((r) => r.plannedTotal)),
    categories: new Map(setting.categories.map((c) => [c.id, c.name])),
  };
}

/** A row's name as the time system says it: project, task, and code. */
export function rowName(r: Pick<SheetRow, 'kind' | 'line' | 'category' | 'scopeName'>, categories: ReadonlyMap<string, string>): string {
  if (r.line) return [r.line.project, r.line.task, r.line.code].filter(Boolean).join(' / ');
  if (r.kind === 'category' && r.category) return categories.get(r.category) ?? r.category;
  return `No charge line${r.scopeName ? ` for ${r.scopeName}` : ''}`;
}
