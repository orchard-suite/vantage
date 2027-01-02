/**
 * What a turn that ran on a host keeps when it ends (ORC-0063 point 12):
 * its use, with its tool calls counted from the calls the conversation
 * shows and the limit that cut it, its counters, the line its person's
 * journal job takes, and the things it rests on. A chat's turn counts on its
 * person's allowance whichever computer ran it (purse.ts). A builder's on
 * the shared host is kept as its run's; one on a person's own machine
 * reports its own spend there, so its turn is kept here at no cost, for the
 * counts of what failed. The journal and the counters of a turn on a
 * person's machine are its session's there.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import type { HostEvent } from '@vantage/host/contract';
import { hubPolicy } from '../hub-settings.ts';
import { COMPACT, type EventBody, type TurnLimit } from './contract.ts';
import { journalSproutTurn } from './journal-turn.ts';
import { purseOf, reportBuilder, type Payer } from './purse.ts';
import { countedAsChat } from '../tracking/spend-place.ts';
import { ToolTally } from './tool-tally.ts';
import { noteNamed } from './old-items.ts';
import { keepTurnThings } from './turn-things.ts';
import { countTurn, recordTurn, type TurnEnd } from './usage.ts';
import { describeTurn } from './watch/describe.ts';
import { deadWhy } from './watch/fail-kind.ts';
import { foldTurns } from './watch/fold.ts';
import { turnRanOn } from './watch/ran-on.ts';

type Ended = Extract<HostEvent, { kind: 'turn.ended' }>;

/** A turn that ended on a host, for what is kept after its transaction. */
export interface HostedEnd {
  readonly userId: string;
  readonly conversationId: string;
  readonly turn: string;
  /** Its use, for the counters and the journal: a turn on the shared host. */
  readonly use?: TurnEnd;
  /** The message its person sent, which the journal takes with the answer: none for one the agent began itself. */
  readonly message?: string;
  /** The limit that cut it. */
  readonly limit?: TurnLimit;
  /** When its person's allowance resets, where that is the limit. */
  readonly resetsAt?: string;
  /** Its person may ask the admins for more. */
  readonly mayAsk?: true;
  /** It summed up a quiet conversation, which its person never asked for (quiet.ts). */
  readonly upkeep?: true;
}

/** A turn's end as its conversation keeps it. */
export function endedOf(e: Ended, end: HostedEnd): EventBody {
  return {
    kind: 'turn.ended',
    turn: e.turn,
    outcome: e.outcome,
    model: e.model,
    tokens: e.tokens,
    costUsd: e.costUsd,
    ms: e.ms,
    ...(e.error !== undefined ? { error: e.error } : {}),
    ...(end.limit ? { limit: end.limit } : {}),
    ...(end.resetsAt ? { resetsAt: end.resetsAt } : {}),
    ...(end.mayAsk ? { mayAsk: true as const } : {}),
    ...(e.resumable ? { resumable: true as const } : {}),
    ...(e.point ? { point: e.point } : {}),
    ...(e.context ? { context: e.context } : {}),
    ...(end.upkeep ? { upkeep: true as const } : {}),
  };
}

/** The turn's tool calls, from the calls its conversation shows. */
async function tally(tx: Db, conversationId: string, turn: string): Promise<ToolTally> {
  const rows = await tx.query<{ kind: string; call: string; name: string | null; error: boolean | null }>(
    // Each side is read out of its events once, whatever order the database joins them in.
    `with started as materialized (
       select e.body->>'call' as call, e.body->>'name' as name from sprout_events e
        where e.conversation_id = $1 and e.body->>'kind' = 'tool.started' and e.body->>'turn' = $2),
          ended as materialized (
       select e.body->>'call' as call, (e.body->>'error')::boolean as error from sprout_events e
        where e.conversation_id = $1 and e.body->>'kind' = 'tool.ended')
     select 'started' as kind, call, name, null::boolean as error from started
     union all
     select 'ended', call, null, error from ended where call in (select call from started)`,
    [conversationId, turn],
  );
  const t = new ToolTally();
  for (const r of rows) if (r.kind === 'started') t.started(r.call, r.name ?? '');
  for (const r of rows) if (r.kind === 'ended') t.ended(r.call, r.error === true);
  return t;
}

/** The limit that cut the turn: a cost limit is what pays for it (purse.ts) where less of that was left than the turn may cost, which is a builder's own cap, or a big job's once an answer grew. */
async function limitOf(ctx: Pick<AppContext, 'config'>, tx: Db, at: Payer & { readonly id: string }, e: Ended, shared: boolean): Promise<Pick<HostedEnd, 'limit' | 'resetsAt' | 'mayAsk'>> {
  if (e.limit !== 'cost') return e.limit ? { limit: e.limit } : {};
  const purse = await purseOf(ctx, tx, at);
  const caps = await hubPolicy({ db: tx, config: ctx.config }, at.org_id);
  const grew = await maybe(tx, "select 1 as grew from sprout_events where conversation_id = $1 and body->>'kind' = 'turn.grew' and body->>'turn' = $2 limit 1", [at.id, e.turn]);
  // The hub's caps on a turn hold the shared host alone.
  const most = !shared ? Infinity : at.works === 'start' ? caps.SPROUT_BUILDER_USD : grew ? Math.max(caps.SPROUT_TURN_USD, caps.SPROUT_BIG_JOB_USD) : caps.SPROUT_TURN_USD;
  // This turn's own cost is not in what was spent yet, so what is left now is what it was let to spend.
  if (purse.usd >= most) return { limit: 'cost' };
  return { limit: 'allowance', ...(purse.resetsAt ? { resetsAt: purse.resetsAt.toISOString() } : {}), ...(purse.mayAsk ? { mayAsk: true as const } : {}) };
}

/** Keeps the turn's use in the host's transaction, and answers what is kept after it, with the limit that cut it. `shared` is a turn on the shared host. */
export async function recordHostedTurn(ctx: Pick<AppContext, 'config'>, tx: Db, at: Payer & { readonly id: string; readonly job_run?: string | null }, e: Ended, shared: boolean): Promise<HostedEnd> {
  const sent = await maybe<{ id: string; waited_ms: number | null; resumes: string | null; upkeep: boolean }>(
    tx,
    `select q.id, q.resumes, q.scheduled and q.text = $3 as upkeep, (extract(epoch from (select min(s.at) from sprout_events s where s.conversation_id = q.conversation_id and s.body->>'kind' = 'turn.started' and s.body->>'turn' = $2) - q.created_at) * 1000)::int as waited_ms
       from sprout_queue q where q.conversation_id = $1 and q.turn = $2 and q.steered is null`,
    [at.id, e.turn, COMPACT],
  );
  const cut = await limitOf(ctx, tx, at, e, shared);
  const { limit } = cut;
  const base = { userId: at.user_id, conversationId: at.id, turn: e.turn, ...(sent?.upkeep ? { upkeep: true as const } : sent ? { message: sent.id } : {}), ...cut };
  const chat = at.works !== 'start' && !at.job_run;
  // A builder on its person's own machine reports what it spent there itself.
  const paidHere = shared || chat;
  const [t, did, ranOn] = [await tally(tx, at.id, e.turn), await describeTurn(tx, at.id, e.turn), await turnRanOn(tx, at.org_id, at.user_id, at.id)];
  const use: TurnEnd = {
    orgId: at.org_id,
    userId: at.user_id,
    conversationId: at.id,
    model: e.model,
    outcome: e.outcome,
    tokens: paidHere ? e.tokens : NO_TOKENS,
    costUsd: paidHere ? e.costUsd : 0,
    ms: e.ms,
    tools: t.calls,
    toolErrors: t.errors,
    toolNames: t.byName(),
    outside: t.outside,
    resumed: sent?.resumes != null,
    ...(sent ? { message: sent.id } : {}),
    ...(sent?.waited_ms != null ? { waitedMs: Math.max(0, sent.waited_ms) } : {}),
    ...(limit ? { limit } : {}),
    ...(e.error !== undefined ? { error: e.error } : {}),
    turn: e.turn,
    did,
    ranOn,
    ...(shared ? {} : { own: true }),
    ...(e.outcome === 'failed' ? { why: deadWhy(e.error, limit) } : {}),
  };
  await recordTurn(tx, use);
  if (!shared) {
    // A chat's session on that machine reports what it spent too: the turn kept here is the one that counts.
    if (chat) await countedAsChat(tx, at.org_id, at.id, new Date(Date.now() - e.ms));
    return base;
  }
  if (at.works === 'start') await reportBuilder(tx, at);
  return { ...base, use };
}

const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** Keeps a turn its host never ended: one it would not start, or one lost when the host started again. Such an answer died too, and is counted as one that did. */
export async function recordLostTurn(tx: Db, at: { readonly id: string; readonly org_id: string; readonly user_id: string }, turn: string, error: string, shared: boolean): Promise<void> {
  const [t, did, ranOn] = [await tally(tx, at.id, turn), await describeTurn(tx, at.id, turn), await turnRanOn(tx, at.org_id, at.user_id, at.id)];
  await recordTurn(tx, { orgId: at.org_id, userId: at.user_id, conversationId: at.id, model: '', outcome: 'failed', tokens: NO_TOKENS, costUsd: 0, tools: t.calls, toolErrors: t.errors, toolNames: t.byName(), outside: t.outside, turn, did, ranOn, why: deadWhy(error, undefined), ...(shared ? {} : { own: true }) });
}

/** What a turn keeps once its end is: its counters, the journal line for a turn that answered its person, and the things it rests on. */
export async function settleHostedTurn(ctx: AppContext, end: HostedEnd): Promise<void> {
  await foldTurns(ctx);
  if (end.use) {
    countTurn(ctx, end.use);
    // A turn that was stopped or failed still holds what its person asked and what was done by then.
    if (end.message) await journalSproutTurn(ctx, { orgId: end.use.orgId, userId: end.userId, conversationId: end.conversationId, turn: end.turn, message: end.message });
  }
  if (end.message) await noteNamed(ctx, { conversationId: end.conversationId, turn: end.turn, message: end.message });
  await keepTurnThings(ctx, { userId: end.userId, conversationId: end.conversationId, turn: end.turn });
}
