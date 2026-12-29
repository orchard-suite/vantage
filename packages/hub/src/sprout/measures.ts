/**
 * Sprout's six measures (VAN-5032), counted and never read: each comes from
 * the metered turns, the counts kept when an act is held for Send and when
 * it ends, the people who may use the hub, and what an admin wrote at
 * `sprout` about the bought seats. None reads a conversation, and every
 * count outlives the conversation it came from.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import type { SeatSettings } from './settings.ts';
import { noProving } from '../proving/org.ts';

const DAY_MS = 86_400_000;

/** `changed` is a draft sent after an earlier one of the same kind was dropped for it, and `replaced` is each one dropped. */
export type ActCount = 'held' | 'sent' | 'cancelled' | 'failed' | 'changed' | 'replaced';

/** Keeps that an act was held for a person's Send, or how it ended, apart from its conversation. */
export async function countAct(db: Db, a: { readonly orgId: string; readonly userId: string; readonly via: 'hub' | 'gate' | 'host'; readonly outcome: ActCount }): Promise<void> {
  await db.query('insert into sprout_act_counts (id, org_id, user_id, via, outcome) values ($1, $2, $3, $4, $5)', [`act_${randomId()}`, a.orgId, a.userId, a.via, a.outcome]);
}

/** One measure: its number, what it is out of, and where its facts come from when the hub cannot count them alone. */
export interface Measure {
  readonly key: 'weekly' | 'kept' | 'outside' | 'sent' | 'cost' | 'seats';
  /** The count, or the money for cost; null when there is nothing to count yet. */
  readonly value: number | null;
  /** What it is out of, when it is a share. */
  readonly of?: number;
  /** Where the number comes from, for the two that need facts from outside the hub. */
  readonly source?: string;
}

/** The raw counts, for one organization: what the gauges report and the page shows. */
export interface MeasureCounts {
  readonly weekly: number;
  readonly mayUse: number;
  /** People whose first turn was 30 days ago or more, and those of them who took a turn 30 days or more after it. */
  readonly kept: number;
  readonly keptOf: number;
  readonly outsideTurns: number;
  readonly turns: number;
  readonly held: number;
  readonly sent: number;
  /** The month's money and the people who took a turn in it. */
  readonly monthUsd: number;
  readonly monthPeople: number;
}

const n = (v: unknown): number => Number(v ?? 0);

/** The counts for every organization with a turn, or for the one named: last 7 and 30 days, and the month that `since` starts. */
export async function measureCounts(db: Db, since: Date, orgId?: string): Promise<Map<string, MeasureCounts>> {
  const week = new Date(Date.now() - 7 * DAY_MS);
  const month30 = new Date(Date.now() - 30 * DAY_MS);
  const rows = await db.query<Record<string, string | number> & { org_id: string }>(
    `with orgs_used as (select id as org_id from orgs where id = $4 or ($4::text is null and ${noProving('id')} and exists (select 1 from sprout_turns t where t.org_id = orgs.id))),
          firsts as (select org_id, user_id, min(created_at) as first, max(created_at) as last from sprout_turns where $4::text is null or org_id = $4 group by 1, 2)
     select o.org_id,
       (select count(distinct user_id) from sprout_turns t where t.org_id = o.org_id and t.created_at >= $1) as weekly,
       (select count(*) from users u where u.org_id = o.org_id and u.disabled_at is null and u.pending_since is null) as may_use,
       (select count(*) from firsts f where f.org_id = o.org_id and f.first <= now() - interval '30 days' and f.last >= f.first + interval '30 days') as kept,
       (select count(*) from firsts f where f.org_id = o.org_id and f.first <= now() - interval '30 days') as kept_of,
       (select count(*) filter (where outside) from sprout_turns t where t.org_id = o.org_id and t.created_at >= $2) as outside_turns,
       (select count(*) from sprout_turns t where t.org_id = o.org_id and t.created_at >= $2) as turns,
       (select count(*) filter (where outcome = 'held') from sprout_act_counts a where a.org_id = o.org_id and a.created_at >= $2) as held,
       (select count(*) filter (where outcome = 'sent') from sprout_act_counts a where a.org_id = o.org_id and a.created_at >= $2) as sent,
       (select coalesce(sum(cost_usd), 0) from sprout_turns t where t.org_id = o.org_id and t.created_at >= $3) as month_usd,
       (select count(distinct user_id) from sprout_turns t where t.org_id = o.org_id and t.created_at >= $3) as month_people
     from orgs_used o`,
    [week, month30, since, orgId ?? null],
  );
  return new Map(
    rows.map((r) => [
      r.org_id,
      { weekly: n(r['weekly']), mayUse: n(r['may_use']), kept: n(r['kept']), keptOf: n(r['kept_of']), outsideTurns: n(r['outside_turns']), turns: n(r['turns']), held: n(r['held']), sent: n(r['sent']), monthUsd: n(r['month_usd']), monthPeople: n(r['month_people']) },
    ]),
  );
}

export const NO_COUNTS: MeasureCounts = { weekly: 0, mayUse: 0, kept: 0, keptOf: 0, outsideTurns: 0, turns: 0, held: 0, sent: 0, monthUsd: 0, monthPeople: 0 };

/** The six measures from the counts and what the estate wrote of its bought seats. */
export function sixMeasures(c: MeasureCounts, seat: SeatSettings | undefined): Measure[] {
  return [
    { key: 'weekly', value: c.weekly, of: c.mayUse },
    { key: 'kept', value: c.keptOf ? c.kept : null, of: c.keptOf },
    { key: 'outside', value: c.turns ? c.outsideTurns : null, of: c.turns },
    { key: 'sent', value: c.held ? c.sent : null, of: c.held, source: "Acts Sprout kept for a person's Send, and the ones they sent from the card. A draft they saved to their mail and sent from there is not seen." },
    { key: 'cost', value: c.monthPeople ? c.monthUsd / c.monthPeople : null },
    { key: 'seats', value: seat?.not_renewed ?? null, ...(seat?.bought !== undefined ? { of: seat.bought } : {}), source: 'What an admin wrote at sprout, under seat: the bought seats, and how many were not renewed. The hub cannot see a vendor\'s renewals.' },
  ];
}
