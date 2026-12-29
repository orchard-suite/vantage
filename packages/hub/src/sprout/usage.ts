/** What each Sprout turn spent, kept for the limits and the spend page (VAN-2011) through the ai_use view. */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { HOSTED_RUN } from '../auth/principal.ts';
import type { Tokens, TurnLimit, TurnOutcome } from './contract.ts';
import { GATE_SERVER } from '../live/gate.ts';
import { WEB_TOOLS } from './web.ts';
import type { ToolCount } from './tool-tally.ts';

/** Whether a tool Sprout called is outside the hub (VAN-5032): a person's outside tool through the gate, or the web. */
export function outsideTool(name: string): boolean {
  return name.startsWith(`mcp__${GATE_SERVER}__`) || (WEB_TOOLS as readonly string[]).includes(name);
}

export interface TurnUse {
  readonly orgId: string;
  readonly userId: string;
  readonly conversationId: string;
  readonly model: string;
  readonly outcome: TurnOutcome;
  readonly tokens: Tokens;
  readonly costUsd: number;
  /** The turn ran in a session resumed from the database, so its cache reads show whether the cache stayed warm across the restart. */
  readonly resumed?: boolean;
  /** The limit that cut the turn short, when one did. */
  readonly limit?: TurnLimit;
  /** The queued message the turn answered, whose page names the workspace it was asked from. */
  readonly message?: string;
  /** It called a tool outside the hub: an outside tool through the gate, or the web (VAN-5032). */
  readonly outside?: boolean;
  /** Its tool calls, the ones that failed, and how long its message waited for it (ORC-0071 point 12). */
  readonly tools?: number;
  readonly toolErrors?: number;
  /** Its tool calls by name, and the ones that failed. */
  readonly toolNames?: Readonly<Record<string, ToolCount>>;
  readonly waitedMs?: number;
  /** The persona the turn followed, and its live version then (VAN-5046 point 9). */
  readonly persona?: { readonly name: string; readonly version: number };
}

export async function recordTurn(db: Db, t: TurnUse): Promise<void> {
  await db.query(
    // The workspace is the one its person started the conversation in, else the one whose page the turn's message came from.
    // A job's turn names its run, so the run stays counted after its conversation goes (ORC-0062 point 9). A builder's names its own (purse.ts): neither is its person's use.
    `insert into sprout_turn_rows (id, org_id, user_id, conversation_id, model, outcome, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, limit_hit, resumed, outside, tools, tool_errors, tool_names, waited_ms, persona, persona_version, workspace_id, run, chief)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $15, $16, $17, $19, $18, $20, $21,
       coalesce((select in_space from sprout_conversation_rows where id = $4), (select w.id from sprout_queue q join workspaces w on w.org_id = $2 and w.slug = substring(q.page->>'href' from '/w/([^/?#]+)')
        where q.id = $14 and q.conversation_id = $4)),
       (select coalesce(job_run, case when works = 'start' then '${HOSTED_RUN}' || id end) from sprout_conversation_rows where id = $4),
       coalesce((select day is not null from sprout_conversation_rows where id = $4), false))`,
    [`trn_${randomId()}`, t.orgId, t.userId, t.conversationId, t.model, t.outcome, t.tokens.input, t.tokens.output, t.tokens.cacheRead, t.tokens.cacheWrite, t.costUsd, t.limit ?? null, t.resumed ?? false, t.message ?? null, t.outside ?? false, t.tools ?? 0, t.toolErrors ?? 0, t.waitedMs ?? null, JSON.stringify(t.toolNames ?? {}), t.persona?.name ?? null, t.persona?.version ?? null],
  );
}

/** A turn's end: what it spent, how long it took, what the hub metered as it ran, and why it failed. */
export interface TurnEnd extends TurnUse {
  readonly ms: number;
  readonly metered?: number;
  readonly error?: string;
}

/** Tells the counters and the log of a turn whose use is kept. */
export function countTurn(ctx: Pick<AppContext, 'metrics' | 'log'>, t: TurnEnd): void {
  const { model, outcome, tokens, costUsd, ms, limit } = t;
  const [resumed, outside] = [t.resumed ?? false, t.outside ?? false];
  ctx.metrics.sproutTurns.add(1, { outcome, model, resumed, outside });
  if (limit) ctx.metrics.sproutLimited.add(1, { limit });
  ctx.metrics.sproutTurnTime.record(ms / 1000, { outcome });
  if (costUsd > 0) ctx.metrics.sproutCost.add(costUsd, { model });
  for (const [direction, n] of [['input', tokens.input], ['output', tokens.output], ['cache_read', tokens.cacheRead], ['cache_write', tokens.cacheWrite]] as const) if (n > 0) ctx.metrics.aiTokens.add(n, { model, direction });
  ctx.log.info('sprout.turn', { conversationId: t.conversationId, userId: t.userId, outcome, model, ms, costUsd, input: tokens.input, output: tokens.output, cacheRead: tokens.cacheRead, cacheWrite: tokens.cacheWrite, resumed, ...(t.persona ? { persona: t.persona.name, personaVersion: t.persona.version } : {}), ...(t.metered !== undefined ? { meteredUsd: Number(t.metered.toFixed(6)) } : {}), ...(limit ? { limit } : {}), ...(t.error !== undefined ? { error: t.error } : {}) });
}
