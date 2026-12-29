/**
 * What pays for a conversation. A chat spends its
 * person's allowance for Sprout (revise/limits.ts). A builder, the
 * conversation an item's start opened, spends what the house and its
 * person may spend on agents (VAN-3200), and what its item's workspace may
 * spend on building (tracking/space-budget.ts): a day of chats never leaves
 * a builder short, and a builder never uses up its person's chats. Which
 * computer either runs on changes nothing. A job spends its install's budget (jobs/room.ts).
 *
 * The shared host runs no report of its own for a builder, so the hub
 * keeps one for it as each turn ends: every read of what agents spent, the
 * house's limit first, counts it as any other run's.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { addMonths, dayStart } from '../day.ts';
import { HttpError } from '../http.ts';
import { HOSTED_RUN } from '../auth/principal.ts';
import { allowance, left, refusal, resetsAt } from '../revise/limits.ts';
import { reachedText, standings, windowStart, type Standing } from '../tracking/budget.ts';
import { placeRun } from '../tracking/spend-place.ts';
import { SPROUT_AGENT } from './agent.ts';

/** A conversation, as far as who pays for it goes. */
export interface Payer {
  readonly org_id: string;
  readonly user_id: string;
  /** The conversation, for the item its builder works; none for one still to come. */
  readonly id?: string | undefined;
  /** How it works its item: `start` is a builder. */
  readonly works?: string | null | undefined;
}

/** What a conversation may still spend now. */
export interface Purse {
  /** In US dollars; Infinity with no limit, never below zero. */
  readonly usd: number;
  /** Why it may not run at all now. */
  readonly refusal?: HttpError;
  /** When the limit that holds it back resets, where one does. */
  readonly resetsAt?: Date;
}

/** The run a builder on the shared host is, as the runtime names it on every call it makes. */
export const builderRun = (conversationId: string): string => `${HOSTED_RUN}${conversationId}`;

const DAY_MS = 86_400_000;

/** When a budget's window ends. Half a day past the last midnight is inside the next window however long the clock makes a day. */
function windowEnd(s: Standing): Date {
  if (s.budget.span === 'month') return addMonths(s.from, 1);
  return dayStart(+s.from + ((s.budget.span === 'week' ? 7 : 1) + 0.5) * DAY_MS);
}

const room = (s: Standing): number => Math.max(0, s.budget.amount - s.spent);

async function builderPurse(db: Db, at: Payer, now: Date): Promise<Purse> {
  // A person an admin turned the model off for runs nothing on it, a builder neither.
  if (await maybe(db, 'select 1 as off from ai_user_limits where org_id = $1 and user_id = $2 and blocked', [at.org_id, at.user_id])) return { usd: 0, refusal: new HttpError(403, 'an admin turned the model off for you') };
  const item = at.id === undefined ? undefined : await maybe<{ space: string }>(db, 'select i.workspace_id as space from sprout_conversation_rows c join items i on i.id = c.item_id where c.id = $1', [at.id]);
  const money = (await standings(db, at.org_id, [{ person: at.user_id }, ...(item ? [{ space: item.space }] : []), { house: true }], now)).filter((s) => s.budget.measure === 'money' && (s.budget.currency ?? 'USD') === 'USD');
  if (!money.length) return { usd: Infinity };
  const tight = money.reduce((a, b) => (room(b) < room(a) ? b : a));
  const whose = 'house' in tight.budget.subject ? "the house's agents have reached their limit" : 'space' in tight.budget.subject ? "this space's builders have reached their limit" : 'your agents have reached the limit an admin set for them';
  return { usd: room(tight), resetsAt: windowEnd(tight), ...(tight.reached ? { refusal: new HttpError(429, `${whose}, ${reachedText(tight)}`) } : {}) };
}

/** What a person's own conversation may still spend, and from which limit. */
export async function purseOf(ctx: Pick<AppContext, 'config'>, db: Db, at: Payer, now = new Date()): Promise<Purse> {
  if (at.works === 'start') return builderPurse(db, at, now);
  const a = await allowance(db, ctx.config, at.org_id, at.user_id, now);
  const [no, resets] = [refusal(a), resetsAt(a, now)];
  return { usd: left(a), ...(no ? { refusal: no } : {}), ...(resets ? { resetsAt: resets } : {}) };
}

/** Keeps a builder's spend so far as its run's own report, counted again from the turns the hub kept, once one of them ends. */
export async function reportBuilder(tx: Db, at: { readonly id: string; readonly org_id: string; readonly user_id: string }): Promise<void> {
  const run = builderRun(at.id);
  await tx.query(
    `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events) select $1, $2, $3, $4, c.created_at, now(), 0 from sprout_conversation_rows c where c.id = $5
       on conflict (org_id, id) do update set agent_id = coalesce(runs.agent_id, excluded.agent_id), last_at = greatest(runs.last_at, excluded.last_at)`,
    [at.org_id, run, at.user_id, SPROUT_AGENT.id, at.id],
  );
  await tx.query(
    `insert into run_spend (org_id, run, at, usage, tokens, usd, paid)
     select $1, $2, clock_timestamp(), jsonb_agg(jsonb_build_object('model', m.model, 'input', m.input, 'cacheWrite', m.cache_write, 'cacheRead', m.cache_read, 'output', m.output)), sum(m.input + m.cache_write + m.cache_read + m.output), sum(m.usd), 'tokens'
       from (select model, sum(input_tokens) as input, sum(cache_write_tokens) as cache_write, sum(cache_read_tokens) as cache_read, sum(output_tokens) as output, sum(cost_usd) as usd
               from sprout_turn_rows where org_id = $1 and run = $2 group by model) m
     having count(*) > 0`,
    [at.org_id, run],
  );
  await placeRun(tx, at.org_id, run);
}
