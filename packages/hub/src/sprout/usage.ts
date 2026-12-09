/** What each Sprout turn spent, kept for the limits and the spend page (VAN-2011) through the ai_use view. */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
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
}

export async function recordTurn(db: Db, t: TurnUse): Promise<void> {
  await db.query(
    // The workspace is the one whose page the turn's message came from.
    `insert into sprout_turns (id, org_id, user_id, conversation_id, model, outcome, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, limit_hit, resumed, outside, tools, tool_errors, tool_names, waited_ms, workspace_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $15, $16, $17, $19, $18,
       (select w.id from sprout_queue q join workspaces w on w.org_id = $2 and w.slug = substring(q.page->>'href' from '/w/([^/?#]+)')
        where q.id = $14 and q.conversation_id = $4))`,
    [`trn_${randomId()}`, t.orgId, t.userId, t.conversationId, t.model, t.outcome, t.tokens.input, t.tokens.output, t.tokens.cacheRead, t.tokens.cacheWrite, t.costUsd, t.limit ?? null, t.resumed ?? false, t.message ?? null, t.outside ?? false, t.tools ?? 0, t.toolErrors ?? 0, t.waitedMs ?? null, JSON.stringify(t.toolNames ?? {})],
  );
}
