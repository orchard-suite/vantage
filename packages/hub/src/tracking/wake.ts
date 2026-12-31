/**
 * A session that waits resumes when its wait ends (ORC-1021). The event
 * that made a wait keeps the agent run that made it, and the item keeps
 * that run as its waiter. Once nothing holds the item any more (no wait,
 * no question, no claim), the hub appends one `woke` event, in the answer's
 * own write where an answer ended the wait and by the wake pass where
 * anything else did. It names the run, its session, and its seat, and the broker carries it to
 * whoever resumes that session. The item is then held for that session:
 * another session's claim is refused until the hold ends, and the hold
 * ends only when the waiting session is gone and nothing resumed it in a
 * set time. A conversation in the sandbox hears the wake as a message
 * from the hub. A run that still beats may still resume, and so may one on a
 * machine whose listener sleeps (ORC-1027); either holds the item no
 * longer than WAKE_HOLD_DAYS.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { inService } from '../in-service.ts';
import { append, HUB, stateById } from './store.ts';
import type { EventData } from './state.ts';
import { parseShipTarget, shipWords } from './ship-target.ts';
import { endedWords } from './waited-words.ts';
import { answerLines } from './answer-words.ts';
import { clip } from './notices.ts';
import { itemTransaction } from './feed.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { ASKED, UNCLAIMED, WAITS } from './facts.ts';
import { LOST_SECONDS, WAKE_HOLD_MINUTES, type Seat } from './wake-shape.ts';
import { WAKE_HELD, wakeHoldSql } from './wake-hold.ts';
import { missWakes, noteWake, pickWakes } from './wake-outcome.ts';
import { sendWake } from './wake-hosted.ts';
import { advance } from '../sprout/hosted.ts';
import type { Appended } from './notify-items.ts';

/** A wake that was made: its item, the run that waited and its seat, and the hub's own conversation it went to, if it did. */
export interface MadeWake {
  readonly key: string;
  readonly run: string;
  readonly seat?: Seat;
  readonly chat?: string;
}

/** The longest line a wake carries of how its waits ended. */
const HOW_MAX = 600;
const waitedThing = (target: string): string => {
  const ship = parseShipTarget(target);
  return ship ? shipWords(ship) : target.replace(/^run:([^#]+)#(.+)$/, 'run $2 in $1');
};

/** Whether two runs are one session: the same run, or seats that name the same app session or desktop thread, as a session resumed in a new process is. */
export async function sameSession(db: Db, orgId: string, a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const rows = await db.query<{ seat: Seat | null }>('select seat from runs where org_id = $1 and id = any($2::text[])', [orgId, [a, b]]);
  if (rows.length < 2) return false;
  const [x, y] = rows.map((r) => r.seat ?? {}) as [Seat, Seat];
  return (!!x.thread && x.thread === y.thread) || (!!x.session && x.session === y.session);
}

/** How the waits outside its kind that ended since the session let go of the item did, in a line: a run, a release, a pipeline, or a ruling, each with why when it says one. */
async function howEnded(db: Db, itemId: string, since: string | undefined): Promise<string | undefined> {
  const rows = await db.query<{ data: Extract<EventData, { type: 'waited' }> }>("select data from item_events where item_id = $1 and type = 'waited' and at >= $2 order by position desc limit 5", [itemId, since ?? new Date(0).toISOString()]);
  const said = rows.reverse().map(({ data: d }) => `${waitedThing(d.target)} ${endedWords(d)}${d.reason ? `: ${d.reason.trim().replace(/[.\s]+$/, '')}` : ''}.${d.link ? ` ${d.link}` : ''}`);
  return said.length ? clip(said.join(' '), HOW_MAX) : undefined;
}

/** The item (aliased `i`) is open, or done while its session waited on a release or a pipeline that ended within the day: that session is still owed its wake (ship-waits.ts). */
const WAKES = `(i.class not in ('done', 'parked') or (i.class = 'done' and exists (select 1 from ship_waits sw where sw.item_id = i.id and sw.ended_at > now() - interval '1 day' and sw.ended_at > (i.waiter ->> 'at')::timestamptz)))`;

/** Items (aliased `i`) whose waiter's wait has ended and that nobody holds: a wake is owed. */
export const WOKEN = `i.waiter is not null and ${WAKES} and not ${WAITS} and not ${ASKED} and ${UNCLAIMED}`;

/** The rule read again on one item: it stands, and its space is in service. */
const STILL = `select true as free from items i where i.id = $1 and ${WOKEN} and ${inService('i.workspace_id')}`;

/**
 * Wakes one item's waiter, when its wait has ended: one `woke` event that
 * names the run, its session, and its seat, and, where that session is a
 * conversation the hub opened, the wake as its next message, all in the
 * caller's own write. So no reader ever finds the wait ended and nothing on
 * its way. Reads the item under its row lock. The caller turns the
 * conversation once the write is in (`turnWoken`).
 */
export async function wakeItem(tx: Db, itemId: string): Promise<MadeWake | undefined> {
  const s = await stateById(tx, itemId, true);
  const w = s?.waiter;
  if (!s || !w || !(await maybe<{ free: boolean }>(tx, STILL, [itemId]))) return undefined;
  const kind = await kindById(tx, s.kindId);
  if (!kind) return undefined;
  const members = await membersOf(tx, s.orgId, kind.definition);
  const seat = (await maybe<{ seat: Seat | null }>(tx, 'select seat from runs where org_id = $1 and id = $2', [s.orgId, w.run]))?.seat ?? undefined;
  const how = [await howEnded(tx, s.id, w.at), ...(await answerLines(tx, s))].filter(Boolean).join(' ') || undefined;
  const until = new Date(Date.now() + WAKE_HOLD_MINUTES * 60_000).toISOString();
  const session = seat?.session ?? w.run;
  await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'woke', ...(how ? { how } : {}), run: w.run, agentId: w.agentId, userId: w.userId, session, ...(seat ? { seat } : {}), until }, actor: HUB, key: undefined, answer: `${s.key}: its wait ended, and the session that waited resumes it`, named: (x) => namedBy(kind.definition, x, members) });
  await noteWake(tx, { orgId: s.orgId, itemId: s.id, key: s.key, run: w.run, userId: w.userId, seat, until });
  const chat = await sendWake(tx, { orgId: s.orgId, itemId: s.id, key: s.key, title: s.title, run: w.run, userId: w.userId, until, ...(how ? { how } : {}) });
  return { key: s.key, run: w.run, ...(seat ? { seat } : {}), ...(chat ? { chat } : {}) };
}

/** Wakes the waiter of each item these writes answered a question on, in the same write. An answer the side that asked gave itself wakes nobody: that side is at work. */
export async function wakeAnswered(tx: Db, told: readonly Appended[]): Promise<MadeWake[]> {
  const ids = new Set(told.flatMap(({ after, data: d }) => (d.type === 'answered' && d.via !== 'agent' ? [after.id] : [])));
  const out: MadeWake[] = [];
  for (const id of ids) {
    const made = await wakeItem(tx, id);
    if (made) out.push(made);
  }
  return out;
}

/** Has each conversation these wakes went to take its message now, once the write is in. A failure is logged and never the writer's: the message is kept, and the host's next look takes it. */
export async function turnWoken(ctx: AppContext, woken: readonly MadeWake[]): Promise<void> {
  for (const w of woken) {
    ctx.log.info('item.woke', { item: w.key, run: w.run, machine: w.seat?.machine, app: w.seat?.app, conversationId: w.chat });
    if (w.chat) await advance(ctx, w.chat).catch((err: unknown) => ctx.log.warn('item.woke-hosted.failed', { item: w.key, error: (err as Error).message }));
  }
}

/** Wakes one item's waiter now, if it is owed: a person's press takes the wake that is due rather than send a second message beside it. */
export async function wakeNow(ctx: AppContext, itemId: string): Promise<MadeWake | undefined> {
  const made = await itemTransaction(ctx.db, (tx) => wakeItem(tx, itemId));
  if (made) await turnWoken(ctx, [made]);
  return made;
}

/**
 * The wake pass: wakes each item whose waiter's wait has ended and that no
 * write woke itself. Safe on every worker at once: each item is read again
 * under its row lock. Answers how many it woke.
 */
export async function wakePass(ctx: AppContext, orgId?: string): Promise<number> {
  const missed = await missWakes(ctx.db, orgId);
  if (missed) ctx.log.warn('wake.missed', { count: missed });
  const due = await ctx.db.query<{ id: string }>(`select i.id from items i where ${WOKEN} and ($1::text is null or i.org_id = $1) and ${inService('i.workspace_id')} order by i.updated_at limit 200`, [orgId ?? null]);
  let woke = 0;
  for (const d of due) if (await wakeNow(ctx, d.id)) woke++;
  return woke;
}

/** A wake a listener resumes: the item, the run that waited, its seat, and until when the item is held for it. */
export interface ListenerWake {
  readonly item: string;
  readonly title: string;
  readonly run: string;
  readonly seat: Seat;
  readonly until: string;
  /** How its waits ended, in a line. */
  readonly how?: string;
  /** The whole wake the session hears: news of work it started (what shipped and what waits on its person, to tell them, and what runs next, to act on), or the words a wake carried. */
  readonly message?: string;
}

/**
 * A listener's beat (ORC-1027): keeps that the listener on this machine is
 * awake, and when it beats after a silence, since when; answers the wakes
 * that hold an item for a session this person started on this machine
 * and that no session has claimed since, and the news of work a session
 * on this machine started (VAN-5041 point 14), which holds no item. What
 * a person wrote to a session waits for its machine while that sleeps, and
 * is tried again when it failed.
 */
export async function listenerBeat(db: Db, c: { readonly orgId: string; readonly userId: string; readonly machine: string; readonly apps: readonly string[] }): Promise<ListenerWake[]> {
  await db.query(
    `insert into listeners (org_id, user_id, machine, apps) values ($1, $2, $3, $4::jsonb)
       on conflict (org_id, user_id, machine) do update set apps = excluded.apps, seen_at = now(),
         awake_since = case when listeners.seen_at < now() - make_interval(secs => ${LOST_SECONDS}) then now() else listeners.awake_since end`,
    [c.orgId, c.userId, c.machine, JSON.stringify(c.apps)],
  );
  const rows = await db.query<{ key: string; title: string; run: string; seat: Seat; until: Date; words: string | null; how: string | null }>(
    `select * from (
       select i.key, i.title, i.resume_run as run, r.seat, i.resume_until as until,
              (select e.data ->> 'words' from item_events e where e.item_id = i.id and e.type = 'woke' order by e.position desc limit 1) as words,
              (select e.data ->> 'how' from item_events e where e.item_id = i.id and e.type = 'woke' order by e.position desc limit 1) as how
         from items i join runs r on r.org_id = i.org_id and r.id = i.resume_run
        where i.org_id = $1 and i.resume_woke and r.user_id = $2 and r.seat ->> 'machine' = $3 and ${UNCLAIMED} and i.class <> 'parked' and ${WAKE_HELD}
       union all
       select w.item_key, coalesce(i.title, w.item_key), w.run, r.seat, w.until, w.message, null
         from wake_outcomes w join runs r on r.org_id = w.org_id and r.id = w.run left join item_rows i on i.id = w.item_id
        where w.org_id = $1 and w.user_id = $2 and w.message is not null and ((w.picked_at is null and w.until > now()) or (w.said is not null and ((w.outcome is null and w.picked_at is null and ${wakeHoldSql('w.org_id', 'w.run', 'w.until')}) or (w.outcome = 'failed' and w.until > now())))) and r.seat ->> 'machine' = $3) x
      order by until limit 50`,
    [c.orgId, c.userId, c.machine],
  );
  await pickWakes(db, c.orgId, c.userId, rows.map((r) => ({ item: r.key, run: r.run, until: r.until.toISOString() })));
  return rows.map((r) => ({ item: r.key, title: r.title, run: r.run, seat: r.seat, until: r.until.toISOString(), ...(r.words ? { message: r.words } : r.how ? { how: r.how } : {}) }));
}

/** A listener goes quiet: an admin turned it off, so its machine's sessions no longer hold an item while it sleeps. */
export async function listenerEnd(db: Db, c: { readonly orgId: string; readonly userId: string; readonly machine: string }): Promise<boolean> {
  return (await db.query('delete from listeners where org_id = $1 and user_id = $2 and machine = $3 returning 1', [c.orgId, c.userId, c.machine])).length > 0;
}
