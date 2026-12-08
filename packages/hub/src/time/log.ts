/**
 * A person's time (VAN-3095). Time on an item is a `timed` event in the
 * item's log, written through the one commit every item write takes
 * (VAN-3006); time off an item goes to `time_log` under a category the
 * organization defines. Both are appended, never edited: the newest entry
 * for a person, a day, and an item (or a category and program) is the one
 * that counts, and hours 0 takes it back. An agent may log time for the
 * person it acts for; nothing logs an agent's own time.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import { badRequest, forbidden } from '../http.ts';
import { randomId } from '../crypto.ts';
import { findItem } from '../tracking/access.ts';
import { requirePerson } from '../tracking/apps.ts';
import { commit } from '../tracking/write.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { timeSetting } from './settings.ts';
import { recountTime } from './count.ts';
import { LineFinder, lastPick } from './lines.ts';
import { maybe } from '../db/db.ts';
import { eventOf, keyed } from '../models/event-keys.ts';

/** One entry as a person reads and writes it: an item or a category, a day, and hours. */
export interface Entry {
  readonly day: string;
  readonly hours: number;
  readonly note?: string;
  /** The item, by key, for time on an item. */
  readonly item?: string;
  /** The category, for time off an item. */
  readonly category?: string;
  /** The program (a scope id) time off an item is against; none is the category's own line. */
  readonly program?: string;
  /** The charge line picked when more than one of the program's fits the day, by its id. */
  readonly line?: string;
}

/** An entry as the log holds it, with what the timesheet needs to place it. */
export interface Logged extends Entry {
  readonly title?: string;
  /** For an item: its own scope, its workspace's program, and its workspace's owner, where its charge line is looked for in that order. */
  readonly scopes?: readonly string[];
  readonly workspaceId?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The keys of a person's (`$2`) time entries on each day in [`$3`, `$4`). */
const DAY_KEYS = "array(select 'timed:' || $2::text || ':' || to_char(d, 'YYYY-MM-DD') from generate_series($3::text::date, $4::text::date - 1, interval '1 day') d)";

/** The longest note on one day's time; a longer account is a note on the item. */
export const TIME_NOTE_MAX = 500;

/** A person's entries in the days [from, to), each the newest of its line, the ones that count. */
export async function entriesOf(ctx: AppContext, orgId: string, userId: string, from: string, to: string): Promise<Logged[]> {
  const items = await ctx.dbRead.query<{ key: string; title: string; scopes: string[]; workspace_id: string; data: { day: string; hours: number; note?: string; line?: string } }>(
    `select * from (select distinct on (e.item_id, e.data ->> 'day') i.key, i.title, array_remove(array[i.scope, w.program, w.scope], null) as scopes, i.workspace_id, e.data
       from ${keyed('$1', DAY_KEYS, true)} k ${eventOf('k', 'e')} join items i on i.id = e.item_id join workspaces w on w.id = i.workspace_id
      where e.data ->> 'day' >= $3 and e.data ->> 'day' < $4
      order by e.item_id, e.data ->> 'day', e.position desc) t where (t.data ->> 'hours')::double precision > 0 order by t.data ->> 'day', t.key`,
    [orgId, userId, from, to],
  );
  const off = await ctx.dbRead.query<{ day: string; category: string; scope: string | null; hours: number; note: string | null; line: string | null }>(
    `select * from (select distinct on (day, category, coalesce(scope, '')) to_char(day, 'YYYY-MM-DD') as day, category, scope, hours, note, line
       from time_log where org_id = $1 and user_id = $2 and day >= $3::date and day < $4::date order by day, category, coalesce(scope, ''), position desc) t
      where t.hours > 0 order by t.day, t.category`,
    [orgId, userId, from, to],
  );
  return [
    ...items.map((r): Logged => ({ day: r.data.day, hours: Number(r.data.hours), item: r.key, title: r.title, scopes: r.scopes, workspaceId: r.workspace_id, ...(r.data.note ? { note: r.data.note } : {}), ...(r.data.line ? { line: r.data.line } : {}) })),
    ...off.map((r): Logged => ({ day: r.day, hours: Number(r.hours), category: r.category, ...(r.scope ? { program: r.scope } : {}), ...(r.note ? { note: r.note } : {}), ...(r.line ? { line: r.line } : {}) })),
  ].sort((a, b) => a.day.localeCompare(b.day) || (a.item ?? `~${a.category}`).localeCompare(b.item ?? `~${b.category}`));
}

/** Checks one entry's shape before anything is written. */
export function checkEntry(e: Entry): void {
  if (!DAY.test(e.day) || Number.isNaN(Date.parse(`${e.day}T00:00:00Z`))) throw badRequest(`${e.day} is not a day; write YYYY-MM-DD`);
  if (!Number.isFinite(e.hours) || e.hours < 0 || e.hours > 24) throw badRequest(`hours on ${e.day} are from 0 to 24; 0 takes the entry back`);
  if (Math.round(e.hours * 100) !== e.hours * 100) throw badRequest(`hours are in hundredths at most: ${e.hours}`);
  if (!!e.item === !!e.category) throw badRequest(`an entry on ${e.day} names an item or a category, one of them`);
  if (e.item && e.program) throw badRequest(`time on ${e.item} goes to its own program's line; program is for a category`);
  if (e.note && e.note.length > TIME_NOTE_MAX) throw badRequest(tooLong('note', e.note.length, `a time note is at most ${TIME_NOTE_MAX} characters; write a longer account as a note on the item`));
}

const sameAs = (a: Logged | undefined, e: Entry): boolean => !!a && a.hours === e.hours && (a.note ?? '') === (e.note ?? '') && (a.line ?? '') === (e.line ?? '');

/** Where an entry sits: its item and day, or its category, program, and day. */
export const entrySlot = (e: Entry): string => (e.item ? `${e.item}@${e.day}` : `${e.category}/${e.program ?? ''}@${e.day}`);

/**
 * The line an entry goes to when its program names more than one for its
 * day: the one it names, which must be one of them, or the person's last
 * pick among them.
 */
async function picked(ctx: AppContext, p: Principal, finder: LineFinder, e: Entry, scopes: readonly string[]): Promise<Entry> {
  const { owner, lines } = await finder.fitting(scopes, e.day);
  const refs = owner ? lines.map((l) => `${owner}/${l.id}`) : [];
  if (e.line) {
    if (!refs.includes(e.line)) throw badRequest(`line ${e.line} is not a charge line for ${e.item ?? e.category} on ${e.day}; ${refs.length ? `pick one of ${refs.join(', ')}` : 'none fits, so leave line out'}`);
    return e;
  }
  if (!owner || refs.length < 2) return e;
  const last = await lastPick(ctx.db, p.orgId, p.userId, owner);
  return last && refs.includes(last) ? { ...e, line: last } : e;
}

/**
 * Logs the caller's entries: each sets the hours of its slot, and 0 takes
 * it back. An entry that says what the log already holds writes nothing.
 * Answers one line per entry written.
 */
export async function logTime(ctx: AppContext, p: Principal, entries: readonly Entry[], guard?: (days: readonly string[]) => Promise<void>): Promise<string[]> {
  requirePerson(p, 'logging time');
  if (p.viewAs) throw forbidden('viewing as someone only reads; log time as yourself');
  for (const e of entries) checkEntry(e);
  const slots = new Set<string>();
  for (const e of entries) {
    if (slots.has(entrySlot(e))) throw badRequest(`${entrySlot(e)} is named twice; give each item or category one entry a day`);
    slots.add(entrySlot(e));
  }
  if (!entries.length) return [];
  const days = [...new Set(entries.map((e) => e.day))].sort();
  await guard?.(days);
  const setting = await timeSetting(ctx.db, p.orgId);
  const categories = new Set(setting.categories.map((c) => c.id));
  for (const e of entries) if (e.category && !categories.has(e.category)) throw badRequest(`no category ${e.category}; the organization names ${[...categories].join(', ') || 'none yet (vantage_read time)'}`);
  const end = new Date(Date.parse(`${days[days.length - 1]}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const before = new Map((await entriesOf(ctx, p.orgId, p.userId, days[0]!, end)).map((x) => [entrySlot(x), x]));
  const out: string[] = [];
  const offDays = new Set<string>();
  const finder = new LineFinder(ctx.db, p.orgId, setting);
  for (const given of entries) {
    const f = given.item ? await findItem(ctx, p, given.item) : undefined;
    const scopes = f ? ((await maybe<{ scopes: string[] }>(ctx.db, 'select array_remove(array[i.scope, w.program, w.scope], null) as scopes from items i join workspaces w on w.id = i.workspace_id where i.id = $1', [f.item.id]))?.scopes ?? []) : given.program ? [given.program] : [];
    const e = given.hours ? await picked(ctx, p, finder, given, scopes) : given;
    const prior = before.get(entrySlot(e));
    if (e.hours === 0 ? !prior : sameAs(prior, e)) continue;
    const by = isAgent(p) ? `, logged by your agent` : '';
    if (f) {
      const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
      const data = { type: 'timed' as const, userId: p.userId, day: e.day, hours: e.hours, ...(e.note ? { note: e.note } : {}), ...(e.line ? { line: e.line } : {}) };
      await commit({ ctx, p, key: undefined, quiet: true }, f.item.id, async () => ({ events: [{ id: f.item.id, data }], line: `${e.hours} h on ${f.item.key} for ${e.day}${by}`, key: f.item.key, named: (x) => namedBy(f.kind.definition, x, members) }));
      out.push(e.hours ? `${e.hours} h on ${f.item.key} for ${e.day}` : `took back the time on ${f.item.key} for ${e.day}`);
    } else {
      await ctx.db.query('insert into time_log (id, org_id, user_id, day, category, scope, hours, note, line, actor_id, agent_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)', [randomId(), p.orgId, p.userId, e.day, e.category, e.program ?? null, e.hours, e.note ?? null, e.line ?? null, p.userId, p.agent?.id ?? null]);
      offDays.add(e.day);
      out.push(e.hours ? `${e.hours} h of ${e.category}${e.program ? ` on ${e.program}` : ''} for ${e.day}` : `took back the ${e.category} time for ${e.day}`);
    }
  }
  // Time off an item is not an item event, so its days are counted again here; an item's are counted with the rest of its log.
  if (offDays.size) await recountTime(ctx.db, p.orgId, [...offDays]);
  return out;
}
