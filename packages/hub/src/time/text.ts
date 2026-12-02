/**
 * A timesheet as text (VAN-5002): `timesheet` is the caller's week now,
 * `timesheet/<day>` the week that holds the day, `timesheet/<YYYY-MM>` a
 * month, and `/<person>` after either reads someone else's, for whoever
 * may. A week's text is YAML: its entries, which a write sets, then what
 * Vantage works out from them (the suggestions and the sheet), which a
 * write leaves as it finds them, and its submission (VAN-3096): `status`
 * reads where the week stands, and setting it to `submitted` sends it. A
 * month reads only.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden } from '../http.ts';
import { dayOf } from '../day.ts';
import { sha256 } from '../crypto.ts';
import { entrySlot, logTime, type Entry, type Logged } from './log.ts';
import { addDays, hoursText, monthDays, rowName, sheetOf, sheetPerson, weekDays, weekOf, type Sheet } from './sheet.ts';
import { WEEKDAYS } from './settings.ts';
import { guardOpen, statusLines, submissionOf, submitWeek, type Submission } from './submit.ts';

export const TIMESHEET = 'timesheet';

/** What a timesheet address names: a week by its Sunday, or a month. */
export type Period = { readonly kind: 'week'; readonly start: string } | { readonly kind: 'month'; readonly month: string };

export function periodOf(raw: string | undefined, today = dayOf()): Period {
  if (!raw) return { kind: 'week', start: weekOf(today) };
  if (/^\d{4}-\d{2}$/.test(raw)) return { kind: 'month', month: raw };
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) return { kind: 'week', start: weekOf(raw) };
  throw badRequest(`${raw} is not a period; a timesheet is timesheet/<YYYY-MM-DD> for the week holding that day, or timesheet/<YYYY-MM> for a month`);
}

export const periodText = (pd: Period): string => (pd.kind === 'week' ? pd.start : pd.month);
export const sheetAddress = (pd: Period, person?: string): string => `${TIMESHEET}/${periodText(pd)}${person ? `/${person}` : ''}`;
const daysOf = (pd: Period): string[] => (pd.kind === 'week' ? weekDays(pd.start) : monthDays(pd.month));

const wd = (day: string): string => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]!;
const perDay = (s: Sheet, xs: readonly number[], week: boolean): Record<string, number> => Object.fromEntries(s.days.flatMap((d, i) => (xs[i] ? [[week ? wd(d) : d, xs[i]!]] : [])));

function entryOut(e: Logged): Record<string, unknown> {
  return { day: e.day, ...(e.item ? { item: e.item } : { category: e.category, ...(e.program ? { program: e.program } : {}) }), hours: e.hours, ...(e.line ? { line: e.line } : {}), ...(e.note ? { note: e.note } : {}) };
}

function sheetOut(s: Sheet, week: boolean): Record<string, unknown> {
  const short = s.days.filter((_, i) => s.short[i]).map((d) => (week ? wd(d) : d));
  return {
    expected: week ? Object.fromEntries(s.days.map((d, i) => [wd(d), s.expected[i]!])) : s.expectedTotal,
    logged: perDay(s, s.logged, week),
    ...(short.length ? { short } : {}),
    total: `${hoursText(s.total)} of ${hoursText(s.expectedTotal)}${s.plannedTotal ? `, planned ${hoursText(s.plannedTotal)}` : ''}`,
    rows: s.rows.map((r) => ({
      line: rowName(r, s.categories),
      ...(r.scope ? { program: r.scope } : {}),
      ...(r.line?.['project-id'] ? { 'project-id': r.line['project-id'] } : {}),
      ...(r.line?.['service-item'] ? { 'service-item': r.line['service-item'] } : {}),
      ...(r.ref ? { ref: r.ref } : {}),
      ...(week ? { hours: perDay(s, r.hours, true) } : {}),
      total: r.total,
      ...(r.plannedTotal ? (week ? { planned: perDay(s, r.planned, true) } : { planned: r.plannedTotal }) : {}),
      ...(r.pick ? { pick: [...r.pick] } : {}),
    })),
    programs: Object.fromEntries(s.programs.map((x) => [x.name, x.hours])),
  };
}

/** The week or month as text, and the submission it stands in. */
export function sheetText(s: Sheet, pd: Period, sub: Submission | undefined): string {
  if (pd.kind === 'month') return stringify({ person: s.person, month: pd.month, weeks: [...new Set(s.days.map(weekOf))], sheet: sheetOut(s, false) }, { lineWidth: 0 });
  const doc = {
    person: s.person,
    week: pd.start,
    ...statusLines(sub),
    entries: s.entries.map(entryOut),
    ...(s.suggestions.length ? { suggested: s.suggestions.map((x) => ({ day: x.day, item: x.item, hours: x.hours, why: `held active ${Math.floor(x.minutes / 60)}h${String(x.minutes % 60).padStart(2, '0')} that day: ${x.title}` })) } : {}),
    sheet: sheetOut(s, true),
  };
  return stringify(doc, { lineWidth: 0 });
}

export interface SheetThing {
  readonly address: string;
  readonly version: string;
  readonly text: string;
  readonly sheet: Sheet;
  readonly period: Period;
  readonly submission: Submission | undefined;
}

export async function timesheetThing(ctx: AppContext, p: Principal, period: string | undefined, who: string | undefined): Promise<SheetThing> {
  const pd = periodOf(period);
  const userId = await sheetPerson(ctx, p, who);
  const sheet = await sheetOf(ctx, p, userId, daysOf(pd));
  const submission = pd.kind === 'week' ? await submissionOf(ctx.dbRead, p.orgId, userId, pd.start) : undefined;
  const text = sheetText(sheet, pd, submission);
  return { address: sheetAddress(pd, who), version: (await sha256(text)).slice(0, 16), text, sheet, period: pd, submission };
}

const cell = (h: number): string => (h ? hoursText(h) : '.').padStart(5);

/** The sheet as a grid of lines: the days, each row, and the totals. */
export function sheetOutline(t: SheetThing): string[] {
  const s = t.sheet;
  const week = t.period.kind === 'week';
  const head = `${t.address}: ${s.person}, ${week ? `week of ${s.days[0]}` : `month ${periodText(t.period)}`}, ${hoursText(s.total)} of ${hoursText(s.expectedTotal)} h${s.short.some(Boolean) ? `, short ${s.days.filter((_, i) => s.short[i]).map((d) => (week ? wd(d) : d.slice(5))).join(' ')}` : ''}${s.suggestions.length ? `; ${s.suggestions.length} suggested, confirm by adding them to entries` : ''}`;
  const out = [head, ...(t.submission ? [`status  ${t.submission.status}${t.submission.reason ? `: ${t.submission.reason}` : ''}`] : week ? ['status  open: set status: submitted to send it, when submission is on'] : [])];
  if (week) {
    out.push(`${'line'.padEnd(36)}${s.days.map((d) => wd(d).padStart(5)).join('')}  total`);
    for (const r of s.rows) out.push(`${rowName(r, s.categories).slice(0, 35).padEnd(36)}${r.hours.map(cell).join('')}  ${hoursText(r.total)}${r.plannedTotal ? ` (planned ${hoursText(r.plannedTotal)})` : ''}`);
    out.push(`${'logged'.padEnd(36)}${s.logged.map(cell).join('')}  ${hoursText(s.total)}`, `${'expected'.padEnd(36)}${s.expected.map(cell).join('')}  ${hoursText(s.expectedTotal)}`);
  } else {
    for (const r of s.rows) out.push(`${rowName(r, s.categories)}  ${hoursText(r.total)}${r.plannedTotal ? ` (planned ${hoursText(r.plannedTotal)})` : ''}`);
    out.push(`by program  ${s.programs.map((x) => `${x.name} ${hoursText(x.hours)}`).join(', ') || 'none'}`);
    out.push(`weeks  ${[...new Set(s.days.map(weekOf))].map((w) => `${TIMESHEET}/${w}`).join(' ')}`);
  }
  return out;
}

const EntrySchema = z
  .object({
    day: z.union([z.string(), z.date()]).transform((d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d)),
    item: z.string().min(1).optional(),
    category: z.string().min(1).optional(),
    program: z.string().min(1).optional(),
    hours: z.number(),
    line: z.string().min(1).optional(),
    note: z.string().optional(),
  })
  .strict();

const WeekSchema = z
  .object({ person: z.string(), week: z.union([z.string(), z.date()]).transform((d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d)), status: z.string().optional(), entries: z.array(EntrySchema).nullish(), suggested: z.unknown().optional(), sheet: z.unknown().optional() })
  .passthrough();

/**
 * Writes a week: its entries become what the text says. An entry the
 * text drops is taken back, a new one logged, a changed one logged again.
 */
export async function writeTimesheet(ctx: AppContext, p: Principal, period: string | undefined, who: string | undefined, text: string): Promise<{ status: 'saved' | 'unchanged'; message: string; address: string }> {
  const pd = periodOf(period);
  if (pd.kind === 'month') throw badRequest('a month reads only; write a week: timesheet/<YYYY-MM-DD>');
  const userId = await sheetPerson(ctx, p, who);
  if (userId !== p.userId) throw forbidden('a person writes only their own timesheet; read someone else\'s, and ask them to change it');
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`the timesheet is not YAML: ${(err as Error).message}`);
  }
  const r = WeekSchema.safeParse(raw);
  if (!r.success) throw badRequest(`the timesheet does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  if (r.data.week !== pd.start) throw badRequest(`week: ${r.data.week} is not this sheet's week, ${pd.start}; a week is written at its own address`);
  const days = new Set(weekDays(pd.start));
  const next: Entry[] = (r.data.entries ?? []).map((e) => ({ day: e.day, hours: e.hours, ...(e.item ? { item: e.item.toUpperCase() } : {}), ...(e.category ? { category: e.category } : {}), ...(e.program ? { program: e.program } : {}), ...(e.line ? { line: e.line } : {}), ...(e.note?.trim() ? { note: e.note.trim() } : {}) }));
  for (const e of next) if (!days.has(e.day)) throw badRequest(`${e.day} is not in the week of ${pd.start}; write it at ${TIMESHEET}/${e.day}`);
  const before = await timesheetThing(ctx, p, pd.start, who);
  const kept = new Set(next.map(entrySlot));
  const changes: Entry[] = [...next, ...before.sheet.entries.filter((e) => !kept.has(entrySlot(e))).map((e) => ({ day: e.day, hours: 0, ...(e.item ? { item: e.item } : { category: e.category!, ...(e.program ? { program: e.program } : {}) }) }))];
  const address = sheetAddress(pd, who);
  const lines = await logTime(ctx, p, changes, (touched) => guardOpen(ctx, p, touched));
  const wants = r.data.status?.trim();
  const sent = wants && wants !== (before.submission?.status ?? 'open') ? await submitWeek(ctx, p, pd.start, wants) : undefined;
  const said = [...lines, ...(sent ? [sent] : [])];
  return said.length ? { status: 'saved', address, message: `saved ${address}: ${said.join('; ')}` } : { status: 'unchanged', address, message: `unchanged: ${address}` };
}

/**
 * Copies a week's entries into another week, each to the same weekday,
 * where the later week has nothing logged for that item or category that
 * day. Answers what it logged.
 */
export async function copyWeek(ctx: AppContext, p: Principal, from: string, to: string): Promise<string[]> {
  const src = weekOf(from);
  const dst = weekOf(to);
  if (src === dst) throw badRequest('copy from another week');
  const [a, b] = await Promise.all([sheetOf(ctx, p, p.userId, weekDays(src)), sheetOf(ctx, p, p.userId, weekDays(dst))]);
  const taken = new Set(b.entries.map(entrySlot));
  const shift = (Date.parse(`${dst}T00:00:00Z`) - Date.parse(`${src}T00:00:00Z`)) / 86_400_000;
  const copies: Entry[] = a.entries
    .map((e): Entry => ({ day: addDays(e.day, shift), hours: e.hours, ...(e.item ? { item: e.item } : { category: e.category!, ...(e.program ? { program: e.program } : {}) }), ...(e.line ? { line: e.line } : {}), ...(e.note ? { note: e.note } : {}) }))
    .filter((e) => !taken.has(entrySlot(e)));
  return logTime(ctx, p, copies, (touched) => guardOpen(ctx, p, touched));
}

/** The page a timesheet is drawn on. */
export const timesheetLink = (ctx: Pick<AppContext, 'config'>, pd: Period, person?: string): string => `${ctx.config.PUBLIC_URL}/time/${periodText(pd)}${person ? `?person=${encodeURIComponent(person)}` : ''}`;
