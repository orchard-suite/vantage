/**
 * What an agent on a person's computer asks them now, in the app it runs in
 * (VANW-7789): a question, a plan to approve, or a secret to type. The
 * session's hook sends each as its tool opens, and says so as it closes.
 * A row lives only while the question is open there, so the hub draws the
 * same question and holds nothing of it afterwards.
 *
 * An ask stands while its session does: while the run beats, or while its
 * computer sleeps with a listener on it, which carries an answer to it once
 * it wakes. A secret is kept by its label alone (VAN-2044).
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { eventOf, keyed } from '../models/event-keys.ts';
import { LOST_SECONDS, WAKE_HOLD_MINUTES } from './wake-shape.ts';
import type { ListenerWake } from './wake.ts';

/** What a listener names among its apps when it can carry an answer to a question that is open there. */
export const ANSWERS_APP = 't3:answers';
/** How long a listener has to say what became of an answer before it is handed it again: it answers only a question still open, so a second hand-out is never a second answer. */
const REPORT_SECONDS = 90;
/** The longest a computer sleeps before its open questions are let go of. */
const SLEEP_DAYS = 7;

const Choice = z.object({ label: z.string().min(1).max(500), description: z.string().max(4_000).optional(), preview: z.unknown().optional() }).transform((c) => ({ label: c.label, ...(c.description ? { line: c.description } : {}), ...(c.preview ? { preview: true as const } : {}) }));
const Asked = z
  .object({ question: z.string().min(1).max(20_000), header: z.string().max(200).optional(), options: z.array(Choice).max(20).default([]), multiSelect: z.boolean().optional() })
  .transform((q) => ({ text: q.question, ...(q.header ? { header: q.header } : {}), choices: q.options, ...(q.multiSelect ? { multi: true as const } : {}) }));

/** One question as its tool drew it; what else the tool sends is left out. */
export type AskedQuestion = z.output<typeof Asked>;

const Call = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
/** Where the conversation opens in its own app: a web address, never a script. */
const Link = z.string().url().startsWith('https://').max(1_000);

/** A session's own word on what it asks: the question, the plan, or the label of a secret; or, once it knows it, the link of an ask it sent. */
export const AskBody = z.union([
  z.object({ call: Call, kind: z.literal('question'), questions: z.array(Asked).min(1).max(10), link: Link.optional() }).strict(),
  z.object({ call: Call, kind: z.literal('plan'), plan: z.string().min(1).max(100_000), link: Link.optional() }).strict(),
  z.object({ call: Call, kind: z.literal('secret'), label: z.string().min(1).max(500), link: Link.optional() }).strict(),
  z.object({ call: Call, link: Link }).strict(),
]);
export const AskEndBody = z.object({ call: Call.optional() }).strict();

/** What an ask holds, by its kind. */
export type RunAskBody = { readonly questions: readonly AskedQuestion[] } | { readonly plan: string } | { readonly label: string };

export interface RunAskRow {
  readonly run: string;
  readonly call: string;
  readonly kind: 'question' | 'plan' | 'secret';
  readonly body: RunAskBody;
  readonly link: string | null;
  readonly item_id: string | null;
  readonly asked_at: Date;
  readonly answer: string | null;
  readonly answered_at: Date | null;
  readonly picked_at: Date | null;
  readonly missed: string | null;
}

/** SQL for whether an ask (aliased `a`) still stands: its session asked it a moment ago, which may come before its first beat; its session beats; or its computer's listener sleeps or woke less than a hold ago. */
export const askStands = (a: string): string => `exists (select 1 from runs ar where ar.org_id = ${a}.org_id and ar.id = ${a}.run
  and ((ar.ended is null and (${a}.asked_at > now() - make_interval(secs => ${LOST_SECONDS}) or (ar.beats and greatest(ar.seen_at, ar.last_at) > now() - make_interval(secs => ${LOST_SECONDS}))))
    or exists (select 1 from listeners al where al.org_id = ar.org_id and al.user_id = ar.user_id and al.machine = ar.seat ->> 'machine' and al.seen_at > now() - make_interval(days => ${SLEEP_DAYS})
         and (al.seen_at < now() - make_interval(secs => ${LOST_SECONDS}) or al.awake_since > now() - make_interval(mins => ${WAKE_HOLD_MINUTES})))))`;

/** SQL for whether the agent at the item (aliased `i`) has stopped on an ask of its own in its app. */
export const runAsks = (i: string): string => `exists (select 1 from run_asks ak where ak.item_id = ${i}.id and ${askStands('ak')})`;

/** The work a run has in hand as it asks: what it claims, else what it was handed that is still open and nobody else holds, else the last item it claimed that nobody took since. */
async function itemInHand(db: Db, orgId: string, run: string): Promise<string | null> {
  const row = await maybe<{ id: string }>(
    db,
    `select id from (
       select i.id, 0 as pick, extract(epoch from i.updated_at) as at from items i where i.org_id = $1 and i.claim_run = $2 and i.claim_until > now()
       union all
       select i.id, 1, -h.n from runs r cross join lateral jsonb_array_elements_text(case when jsonb_typeof(r.handout -> 'items') = 'array' then r.handout -> 'items' else '[]'::jsonb end) with ordinality h(key, n) join items i on i.org_id = r.org_id and i.key = h.key
        where r.org_id = $1 and r.id = $2 and i.class not in ('done', 'parked') and not coalesce(i.claim_until > now(), false)
       union all
       select i.id, 2, e.position from ${keyed('$1', "'claim-run:' || $2")} k ${eventOf('k', 'e')} join items i on i.id = e.item_id
        where e.type = 'claimed' and i.class not in ('done', 'parked') and not coalesce(i.claim_until > now(), false) and not exists (select 1 from item_events t where t.item_id = i.id and t.type = 'claimed' and t.position > e.position)) x
      order by pick, at desc limit 1`,
    [orgId, run],
  );
  return row?.id ?? null;
}

/** Keeps what a session asks, or the link of an ask it sent. Only the run's own person's ask is kept. Answers whether it is. */
export async function openAsk(db: Db, p: Pick<Principal, 'orgId' | 'userId'>, run: string, b: z.output<typeof AskBody>): Promise<boolean> {
  if (!('kind' in b)) return (await db.query('update run_asks set link = $4 where org_id = $1 and run = $2 and call = $3 and user_id = $5 returning 1', [p.orgId, run, b.call, b.link, p.userId])).length > 0;
  const body: RunAskBody = b.kind === 'question' ? { questions: b.questions } : b.kind === 'plan' ? { plan: b.plan } : { label: b.label };
  const kept = await db.query(
    `insert into run_asks (org_id, run, call, user_id, kind, body, link, item_id)
       select $1, $2, $3, $4, $5, $6::jsonb, $7, $8 where exists (select 1 from runs where org_id = $1 and id = $2 and user_id = $4)
       on conflict (org_id, run, call) do update set body = excluded.body, link = coalesce(excluded.link, run_asks.link) returning 1`,
    [p.orgId, run, b.call, p.userId, b.kind, JSON.stringify(body), b.link ?? null, await itemInHand(db, p.orgId, run)],
  );
  return kept.length > 0;
}

/** An ask closed in its app, or every ask of the run: its turn went on, its session ended, or its person stopped it. Answers how many. */
export async function closeAsks(db: Db, orgId: string, run: string, call?: string): Promise<number> {
  return (await db.query('delete from run_asks where org_id = $1 and run = $2 and ($3::text is null or call = $3) returning 1', [orgId, run, call ?? null])).length;
}

/** Asks whose session is gone for good are let go of. */
export async function dropGoneAsks(db: Db): Promise<number> {
  return (await db.query(`delete from run_asks a where not ${askStands('a')} returning 1`)).length;
}

/** The asks that stand on these runs, oldest first. */
export async function standingAsks(db: Db, orgId: string, runs: readonly string[]): Promise<RunAskRow[]> {
  return db.query<RunAskRow>(`select a.run, a.call, a.kind, a.body, a.link, a.item_id, a.asked_at, a.answer, a.answered_at, a.picked_at, a.missed from run_asks a where a.org_id = $1 and a.run = any($2::text[]) and ${askStands('a')} order by a.asked_at, a.call`, [orgId, [...runs]]);
}

/** A person's own asks that stand on an item, oldest first, with the computer each waits on. */
export async function asksOf(db: Db, orgId: string, userId: string): Promise<(RunAskRow & { readonly key: string; readonly app: string | null; readonly machine: string | null })[]> {
  return once(`asks-of\n${orgId}\n${userId}`, ['run_asks', 'runs', 'listeners', 'item_rows'], () => db.query(
    `select a.run, a.call, a.kind, a.body, a.link, a.item_id, a.asked_at, a.answer, a.answered_at, a.picked_at, a.missed, i.key, r.seat ->> 'app' as app, r.seat ->> 'machine' as machine
       from run_asks a join runs r on r.org_id = a.org_id and r.id = a.run join items i on i.id = a.item_id
      where a.org_id = $1 and a.user_id = $2 and ${askStands('a')} order by a.asked_at, a.call`,
    [orgId, userId],
  ));
}

/** The id a listener reports an answer by. */
export const answerId = (run: string, call: string): string => `ask:${run}:${call}`;

/** An answer a listener carries to the app its question is open in. */
export interface CarriedAnswer extends Pick<ListenerWake, 'run' | 'seat'> {
  readonly call: string;
  readonly answer: string;
}

/** The answers a person gave here to questions open on this machine that their listener has not carried yet. */
export async function answersFor(db: Db, c: { readonly orgId: string; readonly userId: string; readonly machine: string; readonly apps: readonly string[] }): Promise<CarriedAnswer[]> {
  if (!c.apps.includes(ANSWERS_APP)) return [];
  return db.query<CarriedAnswer>(
    `update run_asks a set picked_at = now() from runs r
      where a.org_id = $1 and a.user_id = $2 and a.answer is not null and a.landed_at is null and (a.picked_at is null or a.picked_at < now() - make_interval(secs => ${REPORT_SECONDS})) and r.org_id = a.org_id and r.id = a.run and r.seat ->> 'machine' = $3 returning a.run, a.call, a.answer, r.seat`,
    [c.orgId, c.userId, c.machine],
  );
}

/**
 * What a listener says of an answer it carried: it landed, and the ask
 * closes as its session goes on; the question was no longer open there, so
 * it closes here too; or it did not reach it, and the person may answer
 * again. Answers whether the hub holds that ask for the person.
 */
export async function reportAnswer(db: Db, p: { readonly orgId: string; readonly userId: string }, id: string, outcome: 'landed' | 'failed' | 'no-session' | 'app-gone', reason: string | undefined): Promise<boolean> {
  const at = 'org_id = $1 and user_id = $2 and $3 = \'ask:\' || run || \':\' || call';
  const on = [p.orgId, p.userId, id];
  if (outcome === 'landed') return (await db.query(`update run_asks set landed_at = now() where ${at} and answer is not null returning 1`, on)).length > 0;
  if (outcome === 'no-session') return (await db.query(`delete from run_asks where ${at} returning 1`, on)).length > 0;
  return (await db.query(`update run_asks set answer = null, answered_at = null, picked_at = null, missed = $4 where ${at} returning 1`, [...on, reason?.slice(0, 300) ?? 'its app did not take it'])).length > 0;
}
