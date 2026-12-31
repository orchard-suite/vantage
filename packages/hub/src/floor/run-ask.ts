/**
 * What an agent asks its person in the app it runs in, as its panel draws
 * it (VANW-7789): the same question, plan, or secret that is open there, so
 * its person answers in either place. An answer given here waits for the
 * listener on that computer, which answers the question in its own app and
 * only while that very question is open. Several questions on one card, a
 * plan, a secret, and a session in a terminal are shown here and answered
 * there. Only the run's own person reads any of it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { LOST_SECONDS, type Seat } from '../tracking/wake-shape.ts';
import { ANSWERS_APP, standingAsks, type AskedQuestion, type RunAskRow } from '../tracking/run-asks.ts';
import { tellPerson } from '../tracking/liveness.ts';
import type { FloorRun } from './read.ts';
import { STEER_MAX } from './words.ts';

/** One ask as the panel draws it. */
export interface RunAsk {
  /** The call that asked it, which an answer names. */
  readonly id: string;
  readonly at: string;
  readonly questions: readonly AskedQuestion[];
  /** The plan it wants approved. */
  readonly plan?: string;
  /** Where the conversation opens in its own app. */
  readonly link?: string;
  /** What was answered here, until its app takes it. */
  readonly sent?: string;
  /** Why the last answer did not reach it. */
  readonly missed?: string;
}

/** What an agent's panel opens with while its agent asks in its own app. */
export interface RunAsks {
  readonly asks: readonly RunAsk[];
  /** The secrets it waits for, by their labels alone. */
  readonly secrets: readonly string[];
  /** The conversation of a secret with no question beside it. */
  readonly link?: string;
  readonly at: string;
  /** It runs in T3 Code; else in a terminal. */
  readonly t3: boolean;
  readonly machine?: string;
  /** The computer sleeps: an answer waits here until it wakes. */
  readonly asleep: boolean;
  /** An answer given here reaches it. */
  readonly reaches: boolean;
}

interface Place {
  readonly seat: Seat | null;
  readonly apps: readonly string[] | null;
  readonly awake: boolean | null;
}

const placeOf = (db: Db, orgId: string, run: string): Promise<Place | undefined> =>
  maybe<Place>(db, `select r.seat, l.apps, l.seen_at > now() - make_interval(secs => ${LOST_SECONDS}) as awake from runs r left join listeners l on l.org_id = r.org_id and l.user_id = r.user_id and l.machine = r.seat ->> 'machine' where r.org_id = $1 and r.id = $2`, [orgId, run]);

/** Whether an answer given in Vantage reaches a session in this place: a T3 Code thread, and a listener there that carries answers. */
const reaches = (w: Place | undefined): boolean => w?.seat?.app === 't3' && !!w.seat.thread && !!w.apps?.includes(ANSWERS_APP);

const viewOf = (a: RunAskRow): RunAsk => ({
  id: a.call,
  at: a.asked_at.toISOString(),
  questions: 'questions' in a.body ? a.body.questions : [],
  ...('plan' in a.body ? { plan: a.body.plan } : {}),
  ...(a.link ? { link: a.link } : {}),
  ...(a.answer ? { sent: a.answer } : {}),
  ...(a.missed && !a.answer ? { missed: a.missed } : {}),
});

/** What the run's page shows its reader of what the agent asks in its app: nothing to anyone but its own person. */
export async function runAsksOf(db: Db, p: Principal, f: Pick<FloorRun, 'id' | 'person'>): Promise<RunAsks | null> {
  if (f.person.id !== p.userId) return null;
  const rows = await standingAsks(db, p.orgId, [f.id]);
  if (!rows.length) return null;
  const w = await placeOf(db, p.orgId, f.id);
  const secrets = rows.filter((r) => r.kind === 'secret');
  return {
    asks: rows.filter((r) => r.kind !== 'secret').map(viewOf),
    secrets: secrets.flatMap((r) => ('label' in r.body ? [r.body.label] : [])),
    ...(secrets[0]?.link ? { link: secrets[0].link } : {}),
    at: rows[0]!.asked_at.toISOString(),
    t3: w?.seat?.app === 't3',
    ...(w?.seat?.machine ? { machine: w.seat.machine } : {}),
    asleep: w?.awake === false,
    reaches: reaches(w),
  };
}

/** Whether an ask is answered from Vantage: one question. */
export const oneQuestion = (a: Pick<RunAsk, 'questions'>): AskedQuestion | undefined => (a.questions.length === 1 ? a.questions[0] : undefined);

/** Keeps a person's answer to a question their own agent has open in its app, for the listener there to carry. */
export async function answerRun(ctx: AppContext, p: Principal, run: string, call: string, text: string): Promise<{ readonly said: string; readonly machine?: string }> {
  if (p.module || p.agent) throw forbidden('a person answers their agent; an agent or an app never does');
  const said = text.trim();
  if (!said) throw badRequest('an answer has words');
  if (said.length > STEER_MAX) throw badRequest(`an answer is at most ${STEER_MAX} characters`);
  const own = await maybe<{ user_id: string | null }>(ctx.db, 'select user_id from runs where org_id = $1 and id = $2', [p.orgId, run]);
  if (own?.user_id !== p.userId) throw new HttpError(404, `run ${run} asks you nothing`);
  const row = (await standingAsks(ctx.db, p.orgId, [run])).find((a) => a.call === call);
  if (!row) throw new HttpError(409, 'that question is closed: it was answered in its own app, or its agent went on');
  const w = await placeOf(ctx.db, p.orgId, run);
  if (!oneQuestion(viewOf(row)) || !reaches(w)) throw badRequest('this one is answered in the app its agent runs in');
  // One answer goes: a second press while the first is on its way changes nothing.
  const kept = await ctx.db.query('update run_asks set answer = $4, answered_at = now(), picked_at = null, missed = null where org_id = $1 and run = $2 and call = $3 and answer is null returning 1', [p.orgId, run, call, said]);
  if (!kept.length) throw new HttpError(409, 'an answer to that question is on its way already');
  await tellPerson(ctx.db, p.userId);
  ctx.log.info('run.answer', { run, machine: w?.seat?.machine, asleep: w?.awake === false });
  return { said, ...(w?.seat?.machine ? { machine: w.seat.machine } : {}) };
}
