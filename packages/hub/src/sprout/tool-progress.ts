/**
 * A slow tool's call on a live card (ORC-0085). The runtime's gate tells
 * the hub that a carded call of a conversation on the shared host began,
 * with how its card reads, and then each step its product tells. Each is
 * kept as the conversation's own `tool.progress` event, so a page opened
 * later draws the same card. The chat draws it in place of the call's row.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { forbidden, HttpError, notFound } from '../http.ts';
import { isRunner } from '../jobs/view.ts';
import { overrides } from '../roles.ts';
import { TOOL_CARD_LANGUAGES, TOOL_STEP_TONES, type EventBody } from './contract.ts';
import { SHARED_HOST } from './hosts.ts';
import { append } from './store.ts';

const words = (most: number) => z.string().max(most);
const cell = z.union([z.string().max(400), z.number().finite(), z.boolean(), z.null()]);

export const ToolCardSchema = z.strictObject({
  tool: z.string().min(1).max(200),
  label: z.string().min(1).max(120),
  title: words(1000).exactOptional(),
  shows: words(16_000).exactOptional(),
  as: z.enum(TOOL_CARD_LANGUAGES).exactOptional(),
  limit: z.number().int().positive().max(86_400_000).exactOptional(),
  cap: z.number().int().positive().max(86_400_000).exactOptional(),
});

export const ToolStepSchema = z.strictObject({
  message: z.string().min(1).max(600),
  progress: z.number().finite().exactOptional(),
  total: z.number().finite().exactOptional(),
  tone: z.enum(TOOL_STEP_TONES).exactOptional(),
  rows: z.number().int().nonnegative().exactOptional(),
  masked: z.array(words(400)).max(50).exactOptional(),
  preview: z.strictObject({ columns: z.array(words(400)).min(1).max(20), rows: z.array(z.array(cell).max(20)).max(10) }).exactOptional(),
});

/** One fact of a carded call: that it began, with its card, or one step. */
export const ToolProgressSchema = z.union([z.strictObject({ card: ToolCardSchema }), z.strictObject({ step: ToolStepSchema })]);

/**
 * Keeps one fact of a carded call of a person's own conversation on the
 * shared host. Only the runtime's own agent or a Platform admin tells one.
 */
export async function toolProgress(ctx: AppContext, p: Principal, id: string, call: string, fact: z.infer<typeof ToolProgressSchema>): Promise<{ seq: number }> {
  if (!overrides(p) && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or a Platform admin tells the hub a tool call's progress");
  if (call.length === 0 || call.length > 200) throw new HttpError(400, 'a call id is 1 to 200 characters');
  const c = await maybe<{ host: string | null }>(ctx.db, 'select host from sprout_conversations where org_id = $1 and id = $2', [p.orgId, id]);
  if (!c) throw notFound(`conversation ${id}`);
  if (c.host !== SHARED_HOST) throw new HttpError(409, 'the conversation no longer runs on the shared host');
  const body: EventBody = 'card' in fact ? { kind: 'tool.progress', call, card: fact.card } : { kind: 'tool.progress', call, step: fact.step };
  // A step is no news to the conversation's list: it neither moves the conversation up nor says it changed.
  const [kept] = await append(ctx.db, id, [body], { quiet: true });
  return { seq: kept?.seq ?? 0 };
}
