/**
 * How long agents worked on an item (VAN-3124), however it closed: by a
 * `finish`, by a commit that says it is done, or from a chat. A run leaves
 * marks as it works: each commit that names an item or a feature, and each
 * item it finishes. What it worked between one mark and the next went to
 * the items the next one names, in equal parts, so a session that builds
 * several items in a row times each of them. Marks made together are one,
 * since a run that commits three changes at once did them together. A run
 * that claimed an item and left no mark for it worked it until it was done.
 *
 * The minutes come from the estate's meter (meter.ts), and for a
 * conversation on the hub, which no meter sees, from the minutes it wrote
 * an event in. A worker works an item out once it has been done for a few
 * minutes, when the meter has heard of its last ones, and keeps the answer,
 * so a page never asks the meter. A run nobody meters leaves the item's
 * time not known, never short.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { hostedConversation, hubNamed } from '../auth/principal.ts';
import { HOMES } from '../proving/org.ts';
import { eventOf, keyed, runOfEvent, workKeys } from '../models/event-keys.ts';
import { RUN_ENDED } from './began.ts';
import { busySince } from './meter.ts';
import { SIZE_DAYS } from './size-scale.ts';
import { enqueue } from '../worker/jobs.ts';

/** How long an item has been done before its time is worked out, in minutes: a machine reports its runs to the meter every few. */
const SETTLE_MINUTES = 10;
/** How many items one job works out; the rest wait for the next, which it asks for. */
const ITEMS_A_RUN = 100;
/** How many runs the meter is asked about at once. */
const ASKS_AT_ONCE = 6;
/** Marks this close together are one piece of work. */
const TOGETHER_MS = 2 * 60_000;

/** What a run left behind as it worked: when, and the items it was for; none for work on a feature with no item. */
export interface Mark {
  readonly at: number;
  readonly items: readonly string[];
  /** When the work began, for work filed after it was over; the mark is when it ended. */
  readonly from?: number;
}

export interface WorkRun {
  readonly id: string;
  readonly started: number;
  readonly marks: readonly Mark[];
}

/** An item to time: when it was first and last moved to done, and the runs that claimed it, each with when it said its work began. */
export interface TimedItem {
  readonly id: string;
  readonly first: number;
  readonly last: number;
  readonly claims: ReadonlyMap<string, number | undefined>;
}

/** A stretch of a run's work, and the share of it that went to an item. */
export interface Stretch {
  readonly item: string;
  readonly run: string;
  readonly from: number;
  readonly to: number;
  readonly share: number;
}

/** A run's marks in order, those made together as one. */
function together(marks: readonly Mark[]): Mark[] {
  const out: Mark[] = [];
  let last = -Infinity;
  for (const m of [...marks].sort((a, b) => a.at - b.at)) {
    const was = out.at(-1);
    if (was && was.from === undefined && m.from === undefined && m.at - last < TOGETHER_MS) out[out.length - 1] = { at: m.at, items: [...new Set([...was.items, ...m.items])] };
    else out.push(m);
    last = m.at;
  }
  return out;
}

/** The stretches of each run's work that went to these items. */
export function stretches(items: readonly TimedItem[], runs: readonly WorkRun[]): Stretch[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: Stretch[] = [];
  for (const run of runs) {
    const named = new Set(run.marks.flatMap((m) => m.items));
    const unmarked = items.filter((i) => i.claims.has(run.id) && !named.has(i.id)).map((i): Mark => ({ at: i.first, items: [i.id] }));
    let prev = run.started;
    for (const m of together([...run.marks, ...unmarked])) {
      const began = m.from ?? (m.items.length === 1 ? byId.get(m.items[0]!)?.claims.get(run.id) : undefined);
      const from = m.from ?? (began !== undefined && began > prev && began < m.at ? began : prev);
      // A commit after an item was done is other work, whatever it names.
      if (m.at > from) for (const id of m.items) if (byId.has(id) && m.at <= byId.get(id)!.last + TOGETHER_MS) out.push({ item: id, run: run.id, from, to: m.at, share: 1 / m.items.length });
      prev = Math.max(prev, m.at);
    }
  }
  return out;
}

/**
 * Done work of an organization whose time is not worked out since it was
 * done, as SQL on `i`. One whose run the meter did not know is asked once
 * more a day later, for a machine that was asleep or offline when it ended.
 */
const DUE = `i.class = 'done' and i.state_since > now() - make_interval(days => ${SIZE_DAYS}) and i.state_since < now() - interval '${SETTLE_MINUTES} minutes'
  and not exists (select 1 from item_times t where t.item_id = i.id and t.measured_at > i.state_since
    and (t.seconds is not null or t.runs = 0 or t.measured_at > i.state_since + interval '1 day' or i.state_since > now() - interval '1 day'))`;

/** The organizations with finished work to time, on a hub with a meter. */
export async function timeOrgs(ctx: AppContext): Promise<string[]> {
  if (!ctx.config.TALLY_URL || !ctx.config.TALLY_TOKEN) return [];
  return (await ctx.db.query<{ id: string }>(`select o.id from (${HOMES}) o where exists (select 1 from items i where i.org_id = o.id and ${DUE})`)).map((r) => r.id);
}

const time = (d: Date | string): number => new Date(d).getTime();

/** What the record says of the work on these items: each item's claims, every mark of each run that worked one, and the runs that must be timed for an item's time to be known: those that claimed it, and those the hub never heard start. */
async function worked(db: Db, orgId: string, ids: readonly string[]): Promise<{ items: TimedItem[]; runs: WorkRun[]; on: ReadonlyMap<string, ReadonlySet<string>> }> {
  const keys = await db.query<{ item_id: string; key: string }>('select item_id, key from item_keys where org_id = $1 and item_id = any($2::text[])', [orgId, ids]);
  const claims = await db.query<{ item_id: string; run: string; began: Date | null }>(
    `select e.item_id, er.run, min((e.data ->> 'began')::timestamptz) as began from item_events e ${runOfEvent('e', 'er', "e.data ->> 'run'")}
      where e.item_id = any($1::text[]) and e.type = 'claimed' and e.data ->> 'run' is not null and e.data ->> 'run' not like 'user:%' group by 1, 2`,
    [ids],
  );
  const done = await db.query<{ item_id: string; first: Date; last: Date }>("select e.item_id, min(e.at) as first, max(e.at) as last from item_events e where e.item_id = any($1::text[]) and e.data ->> 'class' = 'done' group by 1", [ids]);
  const naming = await db.query<{ run: string }>('select distinct run_id as run from run_commits where org_id = $1 and work && $2::text[]', [orgId, keys.map((k) => k.key)]);
  const runs = [...new Set([...claims, ...naming].map((r) => r.run))];
  const commits = await db.query<{ run: string; at: Date; work: string[]; features: string[] }>("select run_id as run, at, work, features from run_commits where org_id = $1 and run_id = any($2::text[]) and (work <> '{}' or features <> '{}')", [orgId, runs]);
  const finished = await db.query<{ run: string; at: Date; item_id: string; ended: Date | null; began: Date | null }>(
    `select distinct on (e.position) er.run, e.at, e.item_id, ${RUN_ENDED('e')} as ended,
            (select min((c.data ->> 'began')::timestamptz) from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.data ? 'began' and c.position < e.position
              and c.position > coalesce((select max(q.position) from item_events q where q.item_id = e.item_id and q.type = 'ran' and q.position < e.position), 0)) as began
       from ${keyed('$1', workKeys('$2', true), true)} k ${eventOf('k', 'e')} ${runOfEvent('e', 'er')} where e.type = 'ran' and er.run = any($2::text[])`,
    [orgId, runs],
  );
  const started = await db.query<{ id: string; at: Date }>('select id, started_at as at from runs where org_id = $1 and id = any($2::text[])', [orgId, runs]);
  // A word shaped like a key that no item holds names nothing.
  const named = new Map((await db.query<{ key: string; item_id: string }>('select key, item_id from item_keys where org_id = $1 and key = any($2::text[])', [orgId, [...new Set(commits.flatMap((c) => c.work))]])).map((r) => [r.key, r.item_id]));
  const marks = new Map<string, Mark[]>();
  const add = (run: string, m: Mark): void => void (marks.get(run) ?? marks.set(run, []).get(run)!).push(m);
  for (const c of commits) {
    const items = [...new Set(c.work.flatMap((k) => named.get(k) ?? []))];
    if (items.length || c.features.length) add(c.run, { at: time(c.at), items });
  }
  for (const f of finished) add(f.run, f.ended && f.began ? { at: time(f.ended), from: time(f.began), items: [f.item_id] } : { at: time(f.at), items: [f.item_id] });
  const ends = new Map(done.map((d) => [d.item_id, d]));
  const had = new Set(started.map((r) => r.id));
  const on = new Map<string, Set<string>>();
  for (const c of claims) (on.get(c.item_id) ?? on.set(c.item_id, new Set()).get(c.item_id)!).add(c.run);
  for (const [run, list] of marks) if (!had.has(run)) for (const id of list.flatMap((m) => m.items)) (on.get(id) ?? on.set(id, new Set()).get(id)!).add(run);
  return {
    items: ids.flatMap((id): TimedItem[] => {
      const at = ends.get(id);
      return at ? [{ id, first: time(at.first), last: time(at.last), claims: new Map(claims.filter((c) => c.item_id === id).map((c) => [c.run, c.began ? time(c.began) : undefined])) }] : [];
    }),
    runs: started.map((r) => ({ id: r.id, started: time(r.at), marks: marks.get(r.id) ?? [] })),
    on,
  };
}

/** The seconds a conversation on the hub worked between two instants: the minutes it wrote an event in; null when it is gone. */
async function talked(db: Db, conversation: string, from: number, to: number): Promise<number | null> {
  const [row] = await db.query<{ there: boolean; minutes: number }>("select exists (select 1 from sprout_conversations where id = $1) as there, count(distinct date_trunc('minute', at))::int as minutes from sprout_events where conversation_id = $1 and at > $2 and at <= $3", [conversation, new Date(from), new Date(to)]);
  return row?.there ? Number(row.minutes) * 60 : null;
}

/** Works out the time of finished items not timed since they were done, the newest first, and keeps it. Answers how many, and whether more wait. A meter that does not answer fails the whole job, which is tried again. */
export async function timeWork(ctx: AppContext, orgId: string): Promise<{ timed: number; more: boolean }> {
  const due = (await ctx.db.query<{ id: string }>(`select i.id from items i where i.org_id = $1 and ${DUE} order by i.state_since desc limit $2`, [orgId, ITEMS_A_RUN + 1])).map((r) => r.id);
  const ids = due.slice(0, ITEMS_A_RUN);
  if (!ids.length) return { timed: 0, more: false };
  const at = new Date();
  const { items, runs, on } = await worked(ctx.db, orgId, ids);
  const pieces = stretches(items, runs);
  // Two stretches of a run often share an end, so each instant is asked for once.
  const asked = new Map<string, Promise<number | null>>();
  const since = (run: string, t: number): Promise<number | null> => {
    const key = `${run} ${t}`;
    return asked.get(key) ?? asked.set(key, busySince(ctx, run, new Date(t))).get(key)!;
  };
  const secondsOf = async (s: Stretch): Promise<number | null> => {
    const chat = hostedConversation(s.run);
    if (chat) return talked(ctx.db, chat, s.from, s.to);
    if (hubNamed(s.run)) return null;
    const [a, b] = await Promise.all([since(s.run, s.from), since(s.run, s.to)]);
    return a === null || b === null ? null : Math.max(0, a - b);
  };
  const took: (number | null)[] = [];
  for (let n = 0; n < pieces.length; n += ASKS_AT_ONCE) took.push(...(await Promise.all(pieces.slice(n, n + ASKS_AT_ONCE).map(secondsOf))));
  const rows = ids.map((id) => {
    const sittings = pieces.flatMap((s, n) => (s.item === id ? [{ run: s.run, at: new Date(s.to).toISOString(), seconds: took[n] === null ? null : Math.round(took[n]! * s.share) }] : []));
    // Every run that worked it has to be timed, or the sum would say less than it took.
    const timed = new Set(sittings.map((s) => s.run));
    const known = sittings.length > 0 && sittings.every((s) => s.seconds !== null) && [...(on.get(id) ?? [])].every((r) => timed.has(r));
    const seconds = known ? sittings.reduce((t, s) => t + s.seconds!, 0) : null;
    return { id, seconds: seconds || null, runs: new Set([...timed, ...(on.get(id) ?? [])]).size, sittings };
  });
  await ctx.db.query(
    `insert into item_times (item_id, org_id, seconds, runs, sittings, measured_at)
     select r.id, $1, r.seconds, r.runs, r.sittings, $3 from jsonb_to_recordset($2::jsonb) as r(id text, seconds integer, runs integer, sittings jsonb) where exists (select 1 from item_rows i where i.id = r.id)
       on conflict (item_id) do update set seconds = excluded.seconds, runs = excluded.runs, sittings = excluded.sittings, measured_at = excluded.measured_at`,
    [orgId, JSON.stringify(rows), at],
  );
  ctx.log.info('work.timed', { items: rows.length, known: rows.filter((r) => r.seconds !== null).length, asks: asked.size });
  return { timed: rows.length, more: due.length > ids.length };
}

/** The one waiting job of an organization's work times. */
export const workTimesKey = (orgId: string): string => `work-times:${orgId}`;

/** The work-times job: one batch, and another queued while more waits. */
export async function runWorkTimes(ctx: AppContext, orgId: string): Promise<void> {
  const { more } = await timeWork(ctx, orgId);
  if (more) await enqueue(ctx.db, { orgId, kind: 'work-times', payload: {}, dedupeKey: workTimesKey(orgId) });
}

/**
 * Every sitting whose time is known, as a table of (item_id, at, seconds):
 * those worked out for an item, and for an item with none, the seconds its
 * run records gave. `items` is a condition on an item's id, as SQL.
 */
export const SITTINGS = (items: (id: string) => string): string => `(
  select t.item_id, (s ->> 'at')::timestamptz as at, (s ->> 'seconds')::float8 as seconds from item_times t cross join lateral jsonb_array_elements(t.sittings) s where t.seconds is not null and ${items('t.item_id')}
  union all
  select e.item_id, e.at, (e.data -> 'run' ->> 'seconds')::float8 from item_events e
   where e.type = 'ran' and e.data -> 'run' ? 'seconds' and ${items('e.item_id')} and not exists (select 1 from item_times t where t.item_id = e.item_id and t.seconds is not null))`;
