/**
 * A session that waits resumes when its wait ends (ORC-1021). The event
 * that made a wait keeps the agent run that made it, and the item keeps
 * that run as its waiter. Once nothing holds the item any more (no wait,
 * no question, no claim), the wake pass appends one `woke` event that
 * names the run, its session, and its seat, and the broker carries it to
 * whoever resumes that session. The item is then held for that session:
 * another session's claim is refused until the hold ends, and the hold
 * ends only when the waiting session is gone and nothing resumed it in a
 * set time. A run that still beats may still resume, and so may one on a
 * machine whose listener sleeps (ORC-1027); either holds the item no
 * longer than WAKE_HOLD_DAYS.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { inService } from '../in-service.ts';
import { append, HUB, stateById } from './store.ts';
import { itemTransaction } from './feed.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { ASKED, UNCLAIMED, WAITS } from './facts.ts';
import { LOST_SECONDS, WAKE_HOLD_DAYS, WAKE_HOLD_MINUTES, type Seat } from './wake-shape.ts';
import { wakeWords, type OrderNews } from './order.ts';

/**
 * Whether a wake's hold still holds: before its end, or, for no longer
 * than WAKE_HOLD_DAYS after the wake, while the waiting run still beats,
 * or while its machine's listener sleeps or woke less than a hold ago.
 * `org`, `run`, and `until` are SQL for the organization, the waiting
 * run, and the hold's end.
 */
export function wakeHoldSql(org: string, run: string, until: string): string {
  const wokeAt = `(${until} - make_interval(mins => ${WAKE_HOLD_MINUTES}))`;
  const beats = `(wr.ended is null and wr.beats and greatest(wr.seen_at, wr.last_at) > now() - make_interval(secs => ${LOST_SECONDS}))`;
  const listens = `exists (select 1 from listeners li where li.org_id = wr.org_id and li.user_id = wr.user_id and li.machine = wr.seat ->> 'machine'
      and (li.seen_at < now() - make_interval(secs => ${LOST_SECONDS}) or greatest(li.awake_since, ${wokeAt}) > now() - make_interval(mins => ${WAKE_HOLD_MINUTES})))`;
  return `(${until} > now() or (${wokeAt} > now() - make_interval(days => ${WAKE_HOLD_DAYS}) and exists (select 1 from runs wr where wr.org_id = ${org} and wr.id = ${run} and (${beats} or ${listens}))))`;
}

/** The item (aliased `i`) is held for the session a wake named. */
export const WAKE_HELD = `(i.resume_woke and ${wakeHoldSql('i.org_id', 'i.resume_run', 'i.resume_until')})`;

/** Whether two runs are one session: the same run, or seats that name the same app session or desktop thread, as a session resumed in a new process is. */
export async function sameSession(db: Db, orgId: string, a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const rows = await db.query<{ seat: Seat | null }>('select seat from runs where org_id = $1 and id = any($2::text[])', [orgId, [a, b]]);
  if (rows.length < 2) return false;
  const [x, y] = rows.map((r) => r.seat ?? {}) as [Seat, Seat];
  return (!!x.thread && x.thread === y.thread) || (!!x.session && x.session === y.session);
}

/** Whether the wake on this item still holds it for the session that waited. */
export async function wakeHolds(db: Db, orgId: string, run: string, until: string): Promise<boolean> {
  return !!(await maybe<{ holds: boolean }>(db, `select ${wakeHoldSql('$1', '$2', '$3::timestamptz')} as holds`, [orgId, run, until]))?.holds;
}

/** Items whose waiter's wait has ended and that nobody holds: what the pass wakes. */
const WOKEN = `i.waiter is not null and i.class not in ('done', 'parked') and not ${WAITS} and not ${ASKED} and ${UNCLAIMED}`;

/**
 * The wake pass: one `woke` event on each item whose waiter's wait has
 * ended, naming the run, its session, and its seat. Safe on every worker
 * at once: each item is read again under its row lock. Answers how many
 * it woke.
 */
export async function wakePass(ctx: AppContext, orgId?: string): Promise<number> {
  const due = await ctx.db.query<{ id: string; org_id: string }>(`select i.id, i.org_id from items i where ${WOKEN} and ($1::text is null or i.org_id = $1) and ${inService('i.workspace_id')} order by i.updated_at limit 200`, [orgId ?? null]);
  let woke = 0;
  for (const d of due) {
    const done = await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, d.id, true);
      const w = s?.waiter;
      if (!s || !w) return false;
      // Read again under the lock: still free of every wait.
      const free = await maybe<{ free: boolean }>(tx, `select true as free from items i where i.id = $1 and ${WOKEN}`, [d.id]);
      if (!free) return false;
      const kind = await kindById(tx, s.kindId);
      if (!kind) return false;
      const members = await membersOf(tx, d.org_id, kind.definition);
      const seat = (await maybe<{ seat: Seat | null }>(tx, 'select seat from runs where org_id = $1 and id = $2', [d.org_id, w.run]))?.seat ?? undefined;
      const until = new Date(Date.now() + WAKE_HOLD_MINUTES * 60_000).toISOString();
      const session = seat?.session ?? w.run;
      await append(tx, { orgId: d.org_id, itemId: s.id, before: s, data: { type: 'woke', run: w.run, agentId: w.agentId, userId: w.userId, session, ...(seat ? { seat } : {}), until }, actor: HUB, key: undefined, answer: `${s.key}: its wait ended, and the session that waited resumes it`, named: (x) => namedBy(kind.definition, x, members) });
      ctx.log.info('item.woke', { item: s.key, run: w.run, machine: seat?.machine, app: seat?.app });
      return true;
    });
    if (done) woke++;
  }
  return woke;
}

/** A wake a listener resumes: the item, the run that waited, its seat, and until when the item is held for it. */
export interface ListenerWake {
  readonly item: string;
  readonly title: string;
  readonly run: string;
  readonly seat: Seat;
  readonly until: string;
  /** What moved, when an order's news woke the session that wrote it (VAN-5049): its log line. */
  readonly news?: string;
  /** The whole wake the session hears for an order's news: what shipped, what is next, and what waits on its person. */
  readonly message?: string;
}

/** The item (aliased `i`, its kind `k`) is an order: its wake is news for the session that wrote it, read even once it is done, and nobody ever claims it. */
const ORDER = "coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'order'";

/**
 * A listener's beat (ORC-1027): keeps that the listener on this machine is
 * awake, and when it beats after a silence, since when; answers the wakes
 * that hold an item for a session this person started on this machine
 * and that no session has claimed since, and the news of each order a
 * session on this machine wrote.
 */
export async function listenerBeat(db: Db, c: { readonly orgId: string; readonly userId: string; readonly machine: string; readonly apps: readonly string[] }): Promise<ListenerWake[]> {
  await db.query(
    `insert into listeners (org_id, user_id, machine, apps) values ($1, $2, $3, $4::jsonb)
       on conflict (org_id, user_id, machine) do update set apps = excluded.apps, seen_at = now(),
         awake_since = case when listeners.seen_at < now() - make_interval(secs => ${LOST_SECONDS}) then now() else listeners.awake_since end`,
    [c.orgId, c.userId, c.machine, JSON.stringify(c.apps)],
  );
  const rows = await db.query<{ key: string; title: string; run: string; seat: Seat; until: Date; told: { news: string; parts?: OrderNews } | null }>(
    `select i.key, i.title, i.resume_run as run, r.seat, i.resume_until as until,
            case when ${ORDER} then (select e.data from item_events e where e.item_id = i.id and e.type = 'told' and not (e.data ? 'quiet') order by e.position desc limit 1) end as told
       from items i join item_kinds k on k.id = i.kind_id join runs r on r.org_id = i.org_id and r.id = i.resume_run
      where i.org_id = $1 and i.resume_woke and r.user_id = $2 and r.seat ->> 'machine' = $3 and (${ORDER} or (${UNCLAIMED} and i.class not in ('done', 'parked'))) and ${WAKE_HELD}
      order by i.resume_until limit 50`,
    [c.orgId, c.userId, c.machine],
  );
  return rows.map((r) => {
    const told = r.told ? { news: r.told.news, message: wakeWords(r, r.told.parts ?? { shipped: [], next: [r.told.news], waits: [] }) } : {};
    return { item: r.key, title: r.title, run: r.run, seat: r.seat, until: r.until.toISOString(), ...told };
  });
}

/** A listener goes quiet: an admin turned it off, so its machine's sessions no longer hold an item while it sleeps. */
export async function listenerEnd(db: Db, c: { readonly orgId: string; readonly userId: string; readonly machine: string }): Promise<boolean> {
  return (await db.query('delete from listeners where org_id = $1 and user_id = $2 and machine = $3 returning 1', [c.orgId, c.userId, c.machine])).length > 0;
}
