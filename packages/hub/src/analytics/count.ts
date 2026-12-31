/**
 * The counted facts (VAN-3081), kept in `work_facts`. Each fact is one
 * thing the item log shows, on the day it happened in the estate's time
 * zone, counted for the workspace and scope of its item, the person it
 * acted for, and its agent:
 *
 * - `run`: a run acted in a workspace that day (ref: the run).
 * - `worked`: a run worked an item that day (ref: the item).
 * - `shipped`: an item first entered a done state, with the time from the
 *   first claim of that cycle to shipped (ref: the move).
 * - `release`: a release carried an item (ref: repository@tag).
 * - `came-back`: an item left a done state for an open one (ref: the move).
 * - `ask`: a question answered, with how long it waited (ref: the answer).
 * - `approval`: a move its lifecycle marks an approval, with how long the
 *   item waited in the state it left (ref: the move).
 * - `spend`: what a run record cost (ref: the record; unit: its currency).
 * - `time`: hours a person logged, on the day they name (VAN-3095; `time/count.ts`).
 * - `commit`: a commit landed on a repository's default branch (VAN-3098),
 *   counted for the person its author's email names, in the workspace of
 *   the connector that read it (ref: repository@sha). A count is context,
 *   never a target, and no number of lines changed is kept.
 *
 * Each fact on an item keeps the item's kind, so a size is read in its
 * own kind's order.
 *
 * A day is recounted whole: its rows are deleted and counted again from
 * the log, so a recount always agrees with a first count. The worker's
 * counts pass (worker/follow.ts) recounts the days of the events written
 * since its mark, and today; the nightly net recounts the last weeks,
 * which catches an item that moved workspace or scope. A page reads the
 * rows as they stand and never counts (VAN-3123 point 2).
 */
import type { Db } from '../db/db.ts';
import type { Lag } from '../models/model.ts';
import { maybe } from '../db/db.ts';
import { dayOf, timeZone } from '../day.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { countTime, holdDays, TIMED_DAYS } from '../time/count.ts';
import { feedBound } from '../tracking/feed.ts';
import { CLAIM_BEGAN, RUN_ENDED } from '../tracking/began.ts';
import { firstAt } from '../models/event-tallies.ts';
import { eventOf, hourKeys, keyed, RUN_OF } from '../models/event-keys.ts';

/** The facts a row may hold. */
export const FACTS = ['run', 'worked', 'shipped', 'release', 'came-back', 'ask', 'approval', 'spend', 'time', 'commit'] as const;
export type Fact = (typeof FACTS)[number];

/** How many days back the nightly net recounts. */
export const NET_DAYS = 35;

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

const WORK = `coalesce(k.root, '') <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}])`;
const SCOPE = 'coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id))';
const DAY = '(e.at at time zone $4)::date';
/** Events of the org in the days [$2, $3), the days read in the zone $4. */
const IN_DAYS = "e.org_id = $1 and e.at >= ($2::date::timestamp at time zone $4) and e.at < ($3::date::timestamp at time zone $4)";
/** The events of the days a count reads, found by the hours they fall in (VAN-3122), with their items and kinds. */
const ITEM = `from ${keyed('$1', hourKeys('($2::date::timestamp at time zone $4)', '($3::date::timestamp at time zone $4)'), true)} hk ${eventOf('hk', 'e')} join items i on i.id = e.item_id join item_kinds k on k.id = i.kind_id`;
const COLS = 'insert into work_facts (org_id, day, fact, workspace_id, scope, item_id, user_id, agent_id, size, ref, value, unit, kind_id)';
/** The class the item stood in before the event. */
const PREV_CLASS = `left join lateral (select p.data ->> 'class' as class from item_events p where p.item_id = e.item_id and p.position < e.position and p.type in ('created', 'moved', 'restated', 'mirrored') and p.data ? 'class' order by p.position desc limit 1) prev on true`;
/** The last claim before the event: whose work it was. */
const LAST_CLAIM = `left join lateral (select c.actor_id, coalesce(c.data ->> 'agentId', c.agent_id) as agent_id from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position < e.position order by c.position desc limit 1) lc on true`;
/** The move before the event. */
const PREV_MOVE = `join lateral (select p.at, p.actor_id, p.agent_id, p.data from item_events p where p.item_id = e.item_id and p.type = 'moved' and p.position < e.position order by p.position desc limit 1) pm on true`;
const MS = (to: string, from: string): string => `greatest(0, extract(epoch from (${to} - ${from})) * 1000)`;

/** One insert per fact, each over the events of the days it recounts. */
const COUNTS: Readonly<Record<Exclude<Fact, 'time'>, string>> = {
  run: `${COLS} select distinct $1, ${DAY}, 'run', i.workspace_id, ${SCOPE}, null::text, r.user_id, r.agent_id, null::text, r.id, null::double precision, null::text, null::text
    ${ITEM} join runs r on r.org_id = e.org_id and r.id = ${RUN_OF('e')}
    where ${IN_DAYS} and e.run is not null and e.actor_id is not distinct from r.user_id and ${WORK}`,
  worked: `${COLS} select distinct $1, ${DAY}, 'worked', i.workspace_id, ${SCOPE}, i.id, r.user_id, r.agent_id, i.labels ->> 'size', i.id, null::double precision, null::text, i.kind_id
    ${ITEM} join runs r on r.org_id = e.org_id and r.id = ${RUN_OF('e')}
    where ${IN_DAYS} and e.run is not null and e.type <> 'created' and e.actor_id is not distinct from r.user_id and ${WORK}`,
  shipped: `${COLS} select $1, ${DAY}, 'shipped', i.workspace_id, ${SCOPE}, i.id, coalesce(c.actor_id, case when e.actor_kind in ('person', 'token') then e.actor_id end), c.agent_id, i.labels ->> 'size', e.id,
      case when c.at is null then null else ${MS("least(w.ended, (e.data ->> 'proven')::timestamptz, e.at)", 'c.at')} end, 'ms', i.kind_id
    ${ITEM} ${PREV_CLASS}
    left join lateral (select max(d.position) as pos from item_events d where d.item_id = e.item_id and d.position < e.position and d.type in ('created', 'moved', 'restated', 'mirrored') and d.data ->> 'class' = 'done') ld on true
    left join lateral (select ${CLAIM_BEGAN('c')} as at, c.actor_id, coalesce(c.data ->> 'agentId', c.agent_id) as agent_id from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position < e.position and c.position > coalesce(ld.pos, 0) order by c.position limit 1) c on true
    left join lateral (select ${RUN_ENDED('x')} as ended from item_events x where x.item_id = e.item_id and x.type = 'ran' and x.position < e.position and x.position > coalesce(ld.pos, 0) order by x.position desc limit 1) w on true
    where ${IN_DAYS} and e.type = 'moved' and e.data ->> 'class' = 'done' and coalesce(prev.class, '') <> 'done' and ${WORK}`,
  release: `${COLS} select $1, ${DAY}, 'release', i.workspace_id, ${SCOPE}, i.id, lc.actor_id, lc.agent_id, i.labels ->> 'size', regexp_replace(e.data ->> 'target', '^release:([^@]+)@(.+)@[^@]+@[0-9a-f]+$', '\\1@\\2'), null::double precision, null::text, i.kind_id
    ${ITEM} ${LAST_CLAIM}
    where ${IN_DAYS} and e.type = 'linked' and e.data ->> 'rel' = 'proof' and e.data ->> 'target' like 'release:%' and ${WORK}`,
  'came-back': `${COLS} select $1, ${DAY}, 'came-back', i.workspace_id, ${SCOPE}, i.id, lc.actor_id, lc.agent_id, i.labels ->> 'size', e.id, null::double precision, null::text, i.kind_id
    ${ITEM} ${PREV_CLASS} ${LAST_CLAIM}
    where ${IN_DAYS} and e.type = 'moved' and e.data ->> 'class' <> 'done' and prev.class = 'done' and ${WORK}`,
  // An answered question (VAN-3137); before it, a move out of a state a question parked the item in.
  ask: `${COLS} select $1, ${DAY}, 'ask', i.workspace_id, ${SCOPE}, i.id, q.actor_id, q.agent_id, i.labels ->> 'size', e.id, ${MS('e.at', 'q.at')}, 'ms', i.kind_id
    ${ITEM} join lateral (select p.at, p.actor_id, p.agent_id from item_events p where p.item_id = e.item_id and p.type = 'asked' and p.data ->> 'id' = e.data ->> 'asked' and p.position < e.position limit 1) q on true
    where ${IN_DAYS} and e.type = 'answered'
    union all
    select $1, ${DAY}, 'ask', i.workspace_id, ${SCOPE}, i.id, pm.actor_id, pm.agent_id, i.labels ->> 'size', e.id, ${MS('e.at', 'pm.at')}, 'ms', i.kind_id
    ${ITEM} ${PREV_MOVE}
    where ${IN_DAYS} and e.type = 'moved' and (pm.data ->> 'question')::boolean is true`,
  approval: `${COLS} select $1, ${DAY}, 'approval', i.workspace_id, ${SCOPE}, i.id, pm.actor_id, pm.agent_id, i.labels ->> 'size', e.id, ${MS('e.at', 'pm.at')}, 'ms', i.kind_id
    ${ITEM} ${PREV_MOVE}
    where ${IN_DAYS} and e.type = 'moved' and pm.data ->> 'to' = e.data ->> 'from'
      and exists (select 1 from jsonb_array_elements(coalesce(k.definition -> 'moves', '[]'::jsonb)) m where m ->> 'from' = e.data ->> 'from' and m ->> 'to' = e.data ->> 'to' and (m ->> 'approval')::boolean is true)`,
  spend: `${COLS} select $1, ${DAY}, 'spend', i.workspace_id, ${SCOPE}, i.id, e.actor_id, e.agent_id, i.labels ->> 'size', e.id, (e.data -> 'run' -> 'cost' ->> 'amount')::double precision, e.data -> 'run' -> 'cost' ->> 'currency', i.kind_id
    ${ITEM}
    where ${IN_DAYS} and e.type = 'ran' and e.data -> 'run' ? 'cost'`,
  commit: `${COLS} select $1, (c.at at time zone $4)::date, 'commit', c.workspace_id, (select w.scope from workspaces w where w.id = c.workspace_id), null::text, a.user_id, null::text, null::text, c.repository || '@' || c.sha, null::double precision, null::text, null::text
    from repository_commits c left join person_addresses a on a.org_id = c.org_id and a.address = c.author_email
    where c.org_id = $1 and c.at >= ($2::date::timestamp at time zone $4) and c.at < ($3::date::timestamp at time zone $4)`,
};

/** Counts the days [from, to) again for one organization. Call inside the refresh's transaction. */
async function recount(tx: Db, orgId: string, from: string, to: string): Promise<void> {
  const params = [orgId, from, to, timeZone()];
  await tx.query('delete from work_facts where org_id = $1 and day >= $2::date and day < $3::date', params.slice(0, 3));
  for (const sql of Object.values(COUNTS)) await tx.query(sql, params);
  await countTime(tx, orgId, from, to);
}

/** Days in order as runs of consecutive days, each [from, to). */
export function spans(days: readonly string[]): [string, string][] {
  const out: [string, string][] = [];
  for (const d of [...new Set(days)].sort()) {
    const last = out[out.length - 1];
    if (last && last[1] === d) last[1] = addDays(d, 1);
    else out.push([d, addDays(d, 1)]);
  }
  return out;
}

/** Counts these days again for one organization, as a refresh does, without moving its mark: the days new commits landed on (VAN-3098). */
export async function recountDays(db: Db, orgId: string, days: readonly string[]): Promise<number> {
  if (!days.length) return 0;
  return db.transaction(async (tx) => {
    await holdDays(tx, orgId, days);
    for (const [a, b] of spans(days)) await recount(tx, orgId, a, b);
    return new Set(days).size;
  });
}

export interface Refreshed {
  readonly days: number;
  readonly mark: number;
}

/**
 * Brings an organization's facts up to its log: recounts every day an
 * event written since the mark falls on, and today; with `net`, also the
 * last NET_DAYS days. The first refresh counts the whole log. One refresh
 * runs at a time per organization; another waits for it.
 */
export async function refreshFacts(db: Db, orgId: string, opts: { net?: boolean; now?: Date } = {}): Promise<Refreshed> {
  const now = opts.now ?? new Date();
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`vantage.facts.${orgId}`]);
    const mark = await maybe<{ position: string }>(tx, 'select position from work_fact_marks where org_id = $1', [orgId]);
    // The mark stops before the oldest write still open, so a refresh never passes an event that has yet to commit (VAN-3120).
    const top = await feedBound(tx);
    const from = mark ? Number(mark.position) : 0;
    if (mark && top === from && !opts.net) return { days: 0, mark: from };
    const today = dayOf(now);
    let days: string[];
    if (!mark) {
      const first = await maybe<{ at: Date | null }>(tx, `select ${firstAt('$1')} as at`, [orgId]);
      const start = first?.at ? dayOf(first.at) : today;
      days = [];
      for (let d = start; d <= today; d = addDays(d, 1)) days.push(d);
    } else {
      const touched = await tx.query<{ day: string }>("select distinct to_char((at at time zone $3)::date, 'YYYY-MM-DD') as day from item_events where org_id = $1 and position > $2 and position <= $4", [orgId, from, timeZone(), top]);
      const timed = await tx.query<{ day: string }>(TIMED_DAYS, [orgId, from, top]);
      days = [...touched.map((r) => r.day), ...timed.map((r) => r.day), today];
    }
    // The net reaches back its weeks whether or not a mark was kept: commits land on days no event touched.
    if (opts.net) for (let i = 0; i < NET_DAYS; i++) days.push(addDays(today, -i));
    // Each day it counts is held, so a count of one day elsewhere waits only for that day.
    await holdDays(tx, orgId, days);
    const runs = spans(days);
    for (const [a, b] of runs) await recount(tx, orgId, a, b);
    await tx.query('insert into work_fact_marks (org_id, position, counted_at) values ($1, $2, now()) on conflict (org_id) do update set position = excluded.position, counted_at = excluded.counted_at', [orgId, top]);
    return { days: new Set(days).size, mark: top };
  });
}

/** The counts' name beside the read models, where the Health room says how far each is behind the feed. */
export const COUNTS_MODEL = 'work-counts';
/** The least time between two counts passes: a recount reads a whole day, so a burst of writes is one. */
export const COUNTS_GAP_MS = 5_000;

/** The first event each organization's facts have not counted, up to the feed's bound `$1`. */
const UNCOUNTED = `from orgs o left join work_fact_marks m on m.org_id = o.id
  left join lateral (select e.at from item_events e where e.org_id = o.id and e.position > coalesce(m.position, 0) and e.position <= $1 order by e.position limit 1) f on true`;

/** One counts pass: brings up to the log each organization with an event its facts have not counted, and one never counted; answers how many. */
export async function countPass(db: Db): Promise<number> {
  const orgs = await db.query<{ id: string }>(`select o.id ${UNCOUNTED} where m.org_id is null or f.at is not null`, [await feedBound(db)]);
  for (const o of orgs) await refreshFacts(db, o.id);
  return orgs.length;
}

/** How far the counts are behind the feed: where the organization that waits longest stands. */
export async function countsLag(db: Db): Promise<Lag> {
  const bound = await feedBound(db);
  const oldest = await maybe<{ position: string; at: Date }>(db, `select coalesce(m.position, 0)::text as position, f.at ${UNCOUNTED} where f.at is not null order by f.at limit 1`, [bound]);
  if (!oldest) return { model: COUNTS_MODEL, position: bound, behind: 0, seconds: 0 };
  return { model: COUNTS_MODEL, position: Number(oldest.position), behind: bound - Number(oldest.position), seconds: Math.max(0, (Date.now() - oldest.at.getTime()) / 1000) };
}
