/**
 * What one answer did, read from its conversation's events as it ends: the
 * acts it called, the calls that failed and why, and how long each part of
 * its start took. The words are read here and nowhere kept: what is kept is
 * names, kinds, counts, and times.
 */
import { maybe, type Db } from '../../db/db.ts';
import { actOf, sentFields, type Act } from './act-name.ts';
import { failureOf, fieldsOf, notAFailure, type Failure, type SentField } from './fail-kind.ts';

export type AskedFrom = 'page' | 'full' | 'card' | 'comment';
export type StartPart = 'place' | 'machine' | 'setup' | 'think';

export interface Fail extends Act, Failure {
  readonly at: Date;
  readonly fields: readonly SentField[];
  readonly past: boolean;
}

export interface Described {
  readonly acts: Readonly<Record<string, { readonly calls: number; readonly errors: number }>>;
  readonly fails: readonly Fail[];
  readonly firstMs?: number;
  readonly parts: Readonly<Partial<Record<StartPart, number>>>;
  readonly askedFrom?: AskedFrom;
  readonly again: boolean;
}

interface Call {
  readonly call: string;
  readonly name: string;
  readonly input: unknown;
  readonly output: string | null;
  readonly error: boolean | null;
  readonly at: Date;
}

/** The words of a message, for comparing two of them; nothing of it is kept. */
const words = (s: string): Set<string> => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
/** Whether a message asks again what the one before it asked: most of the words of both are the same. */
export function asksAgain(before: string, now: string): boolean {
  const [a, b] = [words(before), words(now)];
  if (a.size < 3 || b.size < 3) return false;
  const both = [...a].filter((w) => b.has(w)).length;
  return both / (a.size + b.size - both) >= 0.5;
}

/** A message that follows an answer this soon may be the same one asked again. */
const AGAIN_MS = 10 * 60_000;
const ms = (from: Date | null, to: Date | null): number | undefined => (from && to ? Math.max(0, to.getTime() - from.getTime()) : undefined);

/** The calls of a turn that reached an app, and the ones among them that failed. */
export function callsOf(calls: readonly Call[]): Pick<Described, 'acts' | 'fails'> {
  const acts: Record<string, { calls: number; errors: number }> = {};
  const seen = calls.flatMap((c) => {
    const act = actOf(c.name, c.input);
    if (!act) return [];
    const failed = c.error === true && !notAFailure(c.output ?? '');
    const kept = (acts[`${act.app}/${act.act}`] ??= { calls: 0, errors: 0 });
    kept.calls++;
    if (failed) kept.errors++;
    return [{ c, act, failed, worked: c.error === false }];
  });
  const fails = seen.flatMap(({ c, act, failed }, i): Fail[] =>
    failed ? [{ ...act, ...failureOf(c.output ?? ''), at: new Date(c.at), fields: fieldsOf(sentFields(c.input), c.output ?? ''), past: seen.slice(i + 1).some((later) => later.act.app === act.app && later.worked) }] : [],
  );
  return { acts, fails };
}

export async function describeTurn(db: Db, conversationId: string, turn: string): Promise<Described> {
  const [calls, times] = [
    await db.query<Call>(
      // Each side is read out of its events once, then joined on those words: a join on the events themselves opens each one again for every call it is held against.
      `with began as materialized (
         select e.seq, e.at, e.body->>'call' as call, e.body->>'name' as name, e.body->'input' as input
           from sprout_events e where e.conversation_id = $1 and e.body->>'kind' = 'tool.started' and e.body->>'turn' = $2),
            ended as materialized (
         select e.at, e.body->>'call' as call, left(e.body->>'output', 4000) as output, (e.body->>'error')::boolean as error
           from sprout_events e where e.conversation_id = $1 and e.body->>'kind' = 'tool.ended')
       select b.call, b.name, b.input, e.output, e.error, coalesce(e.at, b.at) as at
         from began b left join ended e on e.call = b.call order by b.seq`,
      [conversationId, turn],
    ),
    await maybe<{ asked: Date | null; text: string | null; card: boolean; page: boolean; comment: boolean; opening: Date | null; ready: Date | null; started: Date | null; first: Date | null; ended_before: Date | null; before: string | null; before_at: Date | null }>(
      db,
      `with t as (select min(e.at) filter (where e.body->>'kind' = 'turn.started') as started, min(e.at) filter (where e.body->>'kind' = 'text') as first
                    from sprout_events e where e.conversation_id = $1 and e.body->>'turn' = $2),
            q as (select q.id, q.created_at, q.text, q.page is not null as page, q.text like '%is kept at \`comments/%' as comment
                    from sprout_queue q where q.conversation_id = $1 and q.turn = $2 and q.steered is null),
            o as (select min(e.at) filter (where e.body->>'on' is not null) as opening, max(e.at) filter (where e.body->>'on' is null) as ready
                    from sprout_events e, q, t where e.conversation_id = $1 and e.body->>'kind' = 'opening' and e.at >= q.created_at and e.at <= t.started),
            b as (select q0.text, q0.created_at from sprout_queue q0, q where q0.conversation_id = $1 and q0.created_at < q.created_at order by q0.created_at desc limit 1)
       select q.created_at as asked, q.text, q.page, q.comment, (c.about_key is not null or c.item_id is not null) as card, o.opening, o.ready, t.started, t.first,
              (select max(e.at) from sprout_events e where e.conversation_id = $1 and e.body->>'kind' = 'turn.ended' and e.at < t.started) as ended_before,
              b.text as before, b.created_at as before_at
         from sprout_conversation_rows c cross join t left join q on true left join o on true left join b on true where c.id = $1`,
      [conversationId, turn],
    ),
  ];
  const called = callsOf(calls);
  if (!times?.asked) return { ...called, parts: {}, again: false };
  // One that waited behind the answer before it is timed from that answer's end: the wait was the person's own.
  const from = times.ended_before && times.ended_before > times.asked ? times.ended_before : times.asked;
  const opening = times.opening && times.ready && times.ready >= times.opening ? times.opening : null;
  const parts: Partial<Record<StartPart, number>> = {};
  const set = (part: StartPart, n: number | undefined): void => void (n === undefined || (parts[part] = n));
  if (opening) {
    set('place', ms(from, opening));
    set('machine', ms(opening, times.ready));
  }
  set('setup', ms(opening ? times.ready : from, times.started));
  set('think', ms(times.started, times.first));
  const firstMs = ms(from, times.first);
  const again = times.before !== null && times.before_at !== null && times.asked.getTime() - times.before_at.getTime() < AGAIN_MS && asksAgain(times.before, times.text ?? '');
  return { ...called, parts, again, ...(firstMs === undefined ? {} : { firstMs }), askedFrom: times.comment ? 'comment' : times.card ? 'card' : times.page ? 'page' : 'full' };
}
