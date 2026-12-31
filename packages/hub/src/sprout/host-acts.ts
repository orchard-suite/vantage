/**
 * The acts a conversation on the shared host holds for its person's Send
 * (GRF-2014). The runtime's gate holds a served tool's act, keeping only
 * its shape, and hands the hub the call's inputs: the hub keeps them as a
 * card, as it keeps an act of its own. Send hands those inputs back for
 * the runtime to check against the shape, make once, and forget; Cancel
 * tells it to forget. The agent hears how each ended with the person's
 * next message.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { forbidden, HttpError, notFound } from '../http.ts';
import { SEND_TIMEOUT_MS } from '../events/broker.ts';
import { isRunner, jobRunner } from '../jobs/runner.ts';
import { overrides } from '../roles.ts';
import { secretResolver } from '../secrets.ts';
import { MAX_CALL_MS, silent } from '../live/gate.ts';
import { gateCard } from '../live/held.ts';
import { eventsAt } from '../live/session.ts';
import { keepAct, TOO_MANY, type ActRow } from './act-store.ts';
import { personOf, SHARED_HOST } from './hosts.ts';
import { countAct } from './measures.ts';
import { append } from './store.ts';
import { personPrincipal } from '../models/desk.ts';
import { voiceOn } from '../voice/uses.ts';
import { homeOf, servedBy } from '../proving/org.ts';

export const HeldSchema = z.object({
  act: z.string().min(1).max(200),
  tool: z.string().min(1).max(200),
  description: z.string().max(4000).optional(),
  inputs: z.record(z.string(), z.unknown()),
});

/**
 * Keeps an act the runtime holds for a person's own conversation on the
 * shared host, and shows its card where the turn stands. Only the
 * runtime's own agent or a Platform admin holds one. A job's conversation
 * has nobody to send it, and one past the cards a conversation holds keeps
 * no more: both answer 409 with why, and the runtime drops the act.
 */
export async function holdHosted(ctx: AppContext, p: Principal, id: string, h: z.infer<typeof HeldSchema>): Promise<{ act: string }> {
  if (!overrides(p) && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or a Platform admin holds an act for a conversation on the shared host");
  const c = await maybe<{ org_id: string; user_id: string; host: string | null; job_run: string | null; turn: string | null }>(
    ctx.db,
    `select c.org_id, c.user_id, c.host, c.job_run, h.turn from sprout_conversations c left join sprout_hosted h on h.conversation_id = c.id where ${servedBy('c.org_id', '$1')} and c.id = $2`,
    [p.orgId, id],
  );
  if (!c) throw notFound(`conversation ${id}`);
  if (c.host !== SHARED_HOST) throw new HttpError(409, 'the conversation no longer runs on the shared host');
  if (c.job_run !== null) throw new HttpError(409, 'a job has nobody to send an act that waits');
  const o = { conversationId: id, orgId: c.org_id, userId: c.user_id };
  // A draft that is not in its person's voice, or a team's, goes back to be written again before anyone sees it (VAN-5097).
  const voiced = await voiceOn(ctx, o, await personPrincipal(ctx.db, c.user_id), h.tool, h.inputs);
  if ('refused' in voiced) throw new HttpError(409, voiced.refused);
  const card = gateCard({ id: h.tool, ...(h.description ? { description: h.description } : {}) }, h.inputs);
  const body = voiced.line ? { ...card, voice: voiced.line } : card;
  const kept = await keepAct(ctx.db, o, { via: 'host', tool: h.tool, args: h.inputs, gateAct: h.act, body });
  if (kept === 'full') throw new HttpError(409, TOO_MANY);
  if (kept.fresh) {
    await append(ctx.db, id, [{ kind: 'act.held', act: kept.id, turn: c.turn ?? '', tool: h.tool, body }]);
    ctx.metrics.sproutActs.add(1, { outcome: 'held', via: 'host' });
    await countAct(ctx.db, { orgId: c.org_id, userId: c.user_id, via: 'host', outcome: 'held' });
    ctx.log.info('sprout.act.held', { conversationId: id, userId: c.user_id, act: kept.id, tool: h.tool, via: 'host' });
  }
  return { act: kept.id };
}

const Said = z.object({ state: z.string(), text: z.string() });

/** How one send at the runtime came out: it ended, or it could not be tried and still waits, with why. */
export type HostSent = { readonly outcome: 'sent' | 'failed'; readonly text: string } | { readonly retry: string };

/**
 * Asks the runtime to make, or forget, the act a card holds, as the person
 * who pressed. The runtime answers a send once the product did, and its hold
 * does not say how long the tool may take, so a send waits the longest any
 * tool may: giving up sooner would call an act lost that still goes.
 */
async function atRuntime(ctx: AppContext, row: ActRow, send: boolean): Promise<Response | 'none'> {
  const runner = jobRunner(ctx.config);
  if (!runner) return 'none';
  const person = await personOf(ctx.db, row.user_id);
  const at = `/v1/conversations/${encodeURIComponent(row.conversation_id)}/acts/${encodeURIComponent(row.gate_act ?? '')}`;
  const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, homeOf(row.org_id), ctx.log)(runner.token);
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const signal = AbortSignal.timeout(send ? MAX_CALL_MS : SEND_TIMEOUT_MS);
  return send
    ? ctx.fetch(eventsAt(runner, `${at}/send`), silent({ method: 'POST', headers, body: JSON.stringify({ person, inputs: row.args }), signal }))
    : ctx.fetch(eventsAt(runner, `${at}?person=${encodeURIComponent(person)}`), { method: 'DELETE', headers, signal });
}

const UNSURE = 'It may or may not have gone. Check before you send it again.';
/** A connection that ended under the call: the runtime had it, so the product may have too. */
const CUT: ReadonlySet<unknown> = new Set(['ECONNRESET', 'ConnectionClosed', 'EPIPE', 'ETIMEDOUT']);

/** Makes a card's act at the runtime, with the inputs the card showed. */
export async function sendHost(ctx: AppContext, row: ActRow): Promise<HostSent> {
  let res: Response | 'none';
  try {
    res = await atRuntime(ctx, row, true);
  } catch (err) {
    // A send that timed out may have reached the product; one that never connected did not.
    if ((err as Error).name === 'TimeoutError') return { outcome: 'failed', text: `The runtime did not answer in time. ${UNSURE}` };
    if (CUT.has((err as { code?: unknown }).code)) return { outcome: 'failed', text: `The connection to the runtime ended before it answered. ${UNSURE}` };
    ctx.log.warn('sprout.act.host.unreachable', { conversationId: row.conversation_id, act: row.id, error: (err as Error).message });
    return { retry: 'The runtime could not be reached. Nothing was sent; try again in a moment.' };
  }
  if (res === 'none') return { outcome: 'failed', text: 'The hub names no runtime, so it was not sent.' };
  const json: unknown = await res.json().catch(() => undefined);
  if (res.ok) {
    const said = Said.safeParse(json);
    if (!said.success) return { outcome: 'failed', text: `The runtime answered in a shape the hub does not read. ${UNSURE}` };
    return { outcome: said.data.state === 'succeeded' ? 'sent' : 'failed', text: said.data.text };
  }
  // A proxy on the way gave up on a call the runtime may still be making.
  if (res.status === 502 || res.status === 504) return { outcome: 'failed', text: `The runtime's answer did not come back (${res.status}). ${UNSURE}` };
  const why = z.object({ error: z.string() }).safeParse(json);
  if (res.status === 403 || res.status === 404) return { outcome: 'failed', text: `It could not be sent: ${why.success ? why.data.error : `the runtime answered ${res.status}`}.` };
  return { retry: `It could not be sent yet: ${why.success ? why.data.error : `the runtime answered ${res.status}`}. Nothing was sent; try again in a moment.` };
}

/** Tells the runtime a cancelled card's act is forgotten. One it cannot reach lets the act age out there: nothing but this card could send it. */
export async function dropHost(ctx: AppContext, row: ActRow): Promise<void> {
  try {
    const res = await atRuntime(ctx, row, false);
    if (res !== 'none' && !res.ok && res.status !== 403) ctx.log.warn('sprout.act.host.drop', { conversationId: row.conversation_id, act: row.id, status: res.status });
  } catch (err) {
    ctx.log.warn('sprout.act.host.drop', { conversationId: row.conversation_id, act: row.id, error: (err as Error).message });
  }
}
