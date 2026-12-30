/**
 * Due dates (VAN-3025). Every item may carry a `due` day (VAN-3140), and it
 * is when the item is owed: a promise, never a wait. An item is overdue when its
 * due day is before today, and due soon from today through the configured
 * number of days after it, both read in the hub's time zone; an item that
 * is done or parked is neither.
 */
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import type { ItemState, LabelValue } from './state.ts';
import { inService } from '../in-service.ts';

/** What a list may ask for: the items due soon, or the items overdue. */
export const DUE_FILTERS = ['soon', 'overdue'] as const;
export type DueFilter = (typeof DUE_FILTERS)[number];

/** An item's due date as the hub reads it today. */
export interface Due {
  readonly date: string;
  readonly overdue: boolean;
  readonly soon: boolean;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_SQL = "'^\\d{4}-\\d{2}-\\d{2}$'";

/** The last day of each quarter, as a goal names its due date by quarter (VAN-3085). */
const QUARTER_END: Readonly<Record<string, string>> = { Q1: '03-31', Q2: '06-30', Q3: '09-30', Q4: '12-31' };

/** An item's due day: its `due`, else the last day of its `quarter` in its `year`. */
export function dueDay(labels: Readonly<Record<string, LabelValue>>): string | undefined {
  const due = labels['due'];
  if (typeof due === 'string') return DAY.test(due) ? due : undefined;
  const q = labels['quarter'];
  const year = labels['year'];
  return typeof q === 'string' && QUARTER_END[q] && typeof year === 'number' ? `${year}-${QUARTER_END[q]}` : undefined;
}

/** The same due day in SQL, over an item aliased `i`. */
const DUE = `coalesce(i.labels ->> 'due', case when i.labels ->> 'year' ~ '^\\d{4}$' then (i.labels ->> 'year') || '-' || (case i.labels ->> 'quarter' ${Object.entries(QUARTER_END).map(([q, d]) => `when '${q}' then '${d}'`).join(' ')} end) end)`;

/** The day `n` days after a YYYY-MM-DD day. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

const open = (cls: ItemState['class']): boolean => cls !== 'done' && cls !== 'parked';

/** An item's due date and where it stands today, or undefined when it has none. */
export function dueOf(labels: Readonly<Record<string, LabelValue>>, cls: ItemState['class'], today: string, soonDays: number): Due | undefined {
  const date = dueDay(labels);
  if (date === undefined) return undefined;
  const live = open(cls);
  return { date, overdue: live && date < today, soon: live && date >= today && date <= addDays(today, soonDays) };
}

/** A due date in a few words: `2026-11-30, overdue`. */
export function dueText(d: Due): string {
  return `${d.date}${d.overdue ? ', overdue' : d.soon ? ', due soon' : ''}`;
}

/**
 * The condition a list of items (aliased `i`) adds to hold
 * only the items due soon or overdue. `next` is the number of its first
 * parameter; it answers the SQL and the parameters to append.
 */
export function dueWhere(filter: DueFilter, next: number, today: string, soonDays: number): { sql: string; params: unknown[] } {
  const base = `i.class not in ('done', 'parked') and ${DUE} ~ ${DAY_SQL}`;
  if (filter === 'overdue') return { sql: `(${base} and ${DUE} < $${next})`, params: [today] };
  return { sql: `(${base} and ${DUE} between $${next} and $${next + 1})`, params: [today, addDays(today, soonDays)] };
}

/** An item that just became due soon or overdue. */
export interface DueNotice {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly kindId: string;
  readonly workspaceId: string;
  readonly due: string;
  readonly status: DueFilter;
  /** Who answers for it, as the item names them. */
  readonly owner: { readonly kind: 'user' | 'team'; readonly id: string } | null;
  readonly holders: readonly string[];
  readonly watchers: readonly string[];
}

/** The most notices one call answers; a caller that gets this many asks again from a later day. */
export const NOTICE_MAX = 1000;

/**
 * The items of an organization that became due soon or overdue after
 * `since` and by `today` (both YYYY-MM-DD, `today` in the hub's time zone
 * when left out): overdue when the due day is on or after `since` and
 * before today, so it was not overdue on `since`; due soon when the due day
 * is in today's window and past the window `since` had. Done and parked
 * items are neither, and so is an entry on the agent watchlist, which its
 * agents keep and the stale-watch pass drops (VAN-3201). Called once a day, with the day it last ran, it names
 * each item once per change.
 */
export async function newlyDue(db: Db, orgId: string, since: string, opts: { today?: string; soonDays: number }): Promise<DueNotice[]> {
  const today = opts.today ?? dayOf();
  if (!DAY.test(since) || !DAY.test(today)) throw new Error('since and today are days, YYYY-MM-DD');
  if (since >= today) return [];
  const rows = await db.query<{ id: string; key: string; title: string; kind_id: string; workspace_id: string; due: string; owner_kind: 'user' | 'team' | null; owner_id: string | null; holders: string[]; watchers: string[] }>(
    `select i.id, i.key, i.title, i.kind_id, i.workspace_id, ${DUE} as due, i.owner_kind, i.owner_id, i.holders, i.watchers
       from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and i.class not in ('done', 'parked') and ${DUE} ~ ${DAY_SQL} and ${inService('i.workspace_id')} and coalesce(k.root, '') <> 'follow-up'
        and ((${DUE} >= $2 and ${DUE} < $3) or (${DUE} > $4 and ${DUE} between $3 and $5))
      order by ${DUE}, i.key limit ${NOTICE_MAX}`,
    [orgId, since, today, addDays(since, opts.soonDays), addDays(today, opts.soonDays)],
  );
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    title: r.title,
    kindId: r.kind_id,
    workspaceId: r.workspace_id,
    due: r.due,
    status: r.due < today ? 'overdue' : 'soon',
    owner: r.owner_kind && r.owner_id ? { kind: r.owner_kind, id: r.owner_id } : null,
    holders: r.holders,
    watchers: r.watchers,
  }));
}
