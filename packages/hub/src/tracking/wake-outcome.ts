/**
 * What became of each wake (ORC-1021, ORC-1027). The hub keeps every wake
 * it makes by the id its listener keeps, with the machine, the app, and the
 * thread or session it resumes. A listener's beat marks it picked; the
 * listener says whether it landed, or why not; a turn of that thread or
 * session marks that a turn ran. A wake for a machine with no listener says
 * so when it is made, and one no listener picked up before its hold ended
 * is missed. A wake for an item whose last wake to the same session still
 * holds, with no turn run since, is folded into it.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { wakeId } from './listener.ts';
import { wakeHolds, wakeHoldSql } from './wake-hold.ts';
import { WAKE_HOLD_DAYS, type Seat } from './wake-shape.ts';

/** How a wake ended: a listener resumed it, a turn ran, or why not. */
export type WakeOutcome = 'landed' | 'turn' | 'failed' | 'no-session' | 'app-gone' | 'missed' | 'no-listener';

/** What a listener says of a wake it tried: it landed, it failed and the next beat tries again, it names no session, or this machine lacks its app. */
export const REPORTED = ['landed', 'failed', 'no-session', 'app-gone'] as const;
export type Reported = (typeof REPORTED)[number];

/** The thread or session a listener resumes for a seat: a T3 Code thread, else the app's session. */
export const targetOf = (seat: Seat | undefined): string | undefined => (seat?.app === 't3' ? seat.thread : seat?.session);

/** Whether a listener runs on the person's machine: none runs where none ever beat, or an admin turned it off. */
export async function hasListener(db: Db, orgId: string, userId: string, machine: string): Promise<boolean> {
  return !!(await maybe(db, 'select 1 from listeners where org_id = $1 and user_id = $2 and machine = $3', [orgId, userId, machine]));
}

/** Why a session's machine cannot be woken, or none when a listener runs there. */
export async function unwakeable(db: Db, orgId: string, userId: string, seat: Seat | undefined): Promise<string | undefined> {
  if (!seat?.machine) return 'it never said which machine it runs on';
  return (await hasListener(db, orgId, userId, seat.machine)) ? undefined : `nothing on ${seat.machine} is listening for the hub`;
}

/** A wake the hub is about to make. */
export interface Wake {
  readonly orgId: string;
  readonly itemId: string;
  readonly key: string;
  readonly run: string;
  readonly userId: string;
  readonly seat: Seat | undefined;
  readonly until: string;
  /** The words the session hears, for news of work it started (VAN-5041 point 14): no item holds them, so the wake does. */
  readonly message?: string;
  /** What a person wrote to the session, as they wrote it, when the wake carries it. */
  readonly said?: string;
}

/**
 * Whether the last wake on this item to the same session still holds and
 * no turn ran since it, so a new one folds into it: unpicked, the listener
 * reads the newest news when it picks it up; landed, the turn it starts
 * reads the item on the hub, newest news and all. One that failed folds
 * nothing, so the next news wakes the session again.
 */
export async function folds(db: Db, w: Pick<Wake, 'orgId' | 'itemId' | 'run'>): Promise<boolean> {
  const row = await maybe<{ until: Date }>(
    db,
    `select until from wake_outcomes where org_id = $1 and item_id = $2 and run = $3 and turn_at is null and (outcome is null or outcome = 'landed')
      and woke_at = (select max(woke_at) from wake_outcomes where org_id = $1 and item_id = $2 and run = $3)`,
    [w.orgId, w.itemId, w.run],
  );
  return !!row && (await wakeHolds(db, w.orgId, w.run, row.until.toISOString()));
}

/**
 * News for a session that started work folds into its last wake that
 * still holds with no turn run since: one not picked up yet takes the new
 * words, and one that landed has its turn read the hub. A wake that carries
 * what a person wrote takes no news: their words go as they are. Answers
 * whether it folded.
 */
export async function foldNews(db: Db, w: Pick<Wake, 'orgId' | 'run'> & { readonly message: string }): Promise<boolean> {
  const row = await maybe<{ id: string; until: Date; picked: boolean }>(
    db,
    `select id, until, picked_at is not null as picked from wake_outcomes where org_id = $1 and run = $2 and message is not null and said is null and turn_at is null and (outcome is null or outcome = 'landed')
      order by woke_at desc limit 1`,
    [w.orgId, w.run],
  );
  if (!row || !(await wakeHolds(db, w.orgId, w.run, row.until.toISOString()))) return false;
  if (!row.picked) await db.query('update wake_outcomes set message = $3 where org_id = $1 and id = $2', [w.orgId, row.id, w.message]);
  return true;
}

/** Keeps a wake as it is made: failed at once when its machine has no listener. */
export async function noteWake(db: Db, w: Wake): Promise<void> {
  const why = await unwakeable(db, w.orgId, w.userId, w.seat);
  await db.query(
    `insert into wake_outcomes (org_id, id, item_id, item_key, run, user_id, machine, app, target, until, outcome, reason, outcome_at, message, said)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, case when $11::text is null then null else now() end, $13, $14) on conflict do nothing`,
    [w.orgId, wakeId({ item: w.key, run: w.run, until: w.until }), w.itemId, w.key, w.run, w.userId, w.seat?.machine ?? null, w.seat?.app ?? null, targetOf(w.seat) ?? null, w.until, why ? 'no-listener' : null, why ?? null, w.message ?? null, w.said ?? null],
  );
}

/** What a person wrote to a session that no listener picked up yet is taken back: they stopped it. */
export async function dropSaid(db: Db, orgId: string, run: string): Promise<void> {
  await db.query("update wake_outcomes set outcome = 'missed', reason = 'its person stopped it first', outcome_at = now(), picked_at = now() where org_id = $1 and run = $2 and said is not null and picked_at is null", [orgId, run]);
}

/** A listener's beat handed these wakes on: each is picked, even one counted missed or unwakeable before. */
export async function pickWakes(db: Db, orgId: string, userId: string, wakes: readonly { readonly item: string; readonly run: string; readonly until: string }[]): Promise<void> {
  if (!wakes.length) return;
  const ids = wakes.map(wakeId);
  await db.query(
    `update wake_outcomes set picked_at = now(), outcome = null, reason = null, outcome_at = null
      where org_id = $1 and user_id = $2 and id = any($3::text[]) and picked_at is null`,
    [orgId, userId, ids],
  );
}

/** What a listener says of a wake it tried; a turn that already ran stands. Answers whether the hub keeps that wake for the person. */
export async function reportWake(db: Db, p: { readonly orgId: string; readonly userId: string }, id: string, outcome: Reported, reason: string | undefined): Promise<boolean> {
  const ran = "outcome = 'turn'";
  const rows = await db.query(
    `update wake_outcomes set outcome = case when ${ran} then outcome else $4 end, reason = case when ${ran} then reason else $5 end,
            outcome_at = case when ${ran} then outcome_at else now() end, picked_at = coalesce(picked_at, now())
      where org_id = $1 and user_id = $2 and id = $3 returning 1`,
    [p.orgId, p.userId, id, outcome, reason?.slice(0, 300) ?? null],
  );
  return rows.length > 0;
}

/** A turn started in one of the person's sessions: each picked wake to its thread or session, in the last days a hold may last, ran a turn. */
export async function turnRan(db: Db, orgId: string, userId: string, run: string): Promise<void> {
  await db.query(
    `update wake_outcomes w set turn_at = now(), outcome = 'turn', reason = null, outcome_at = now()
       from runs r
      where r.org_id = $1 and r.id = $3 and w.org_id = $1 and w.user_id = $2 and w.turn_at is null and w.picked_at is not null
        and w.woke_at > now() - make_interval(days => ${WAKE_HOLD_DAYS})
        and w.target = case when w.app = 't3' then r.seat ->> 'thread' else r.seat ->> 'session' end`,
    [orgId, userId, run],
  );
}

/** Wakes no listener picked up before their hold ended are missed, a failure the hub keeps. Answers how many. */
export async function missWakes(db: Db, orgId?: string): Promise<number> {
  const rows = await db.query(
    `update wake_outcomes w set outcome = 'missed', reason = 'no listener picked it up before its hold ended', outcome_at = now()
      where w.picked_at is null and w.outcome is null and ($1::text is null or w.org_id = $1)
        and w.woke_at > now() - make_interval(days => ${WAKE_HOLD_DAYS + 1}) and not ${wakeHoldSql('w.org_id', 'w.run', 'w.until')} returning 1`,
    [orgId ?? null],
  );
  return rows.length;
}
