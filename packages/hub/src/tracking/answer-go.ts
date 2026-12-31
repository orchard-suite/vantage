/**
 * An answer starts the agent that waits for it (VAN-3065, VAN-3188). The
 * session that asked wakes with it (wake.ts). When that session is gone,
 * the answer of the item's owner starts a new one: the `answered` event
 * keeps the person whose answer it is, and once nothing holds the item (no
 * wait, no question, no claim, no session that may still resume), it starts
 * the way their Start press would, inside the two fuses (VAN-3200). Only a
 * person's answer does this: a step the hub found done by itself is no
 * person's word, so it starts nothing. A go of any kind on the item is
 * carried by its own check, so an answer never puts a second builder on it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { inService } from '../in-service.ts';
import { personPrincipal } from '../models/desk.ts';
import { enqueue } from '../worker/jobs.ts';
import { startOnItem } from '../sprout/item-start.ts';
import { ANSWER_WAITS, ASKED, UNCLAIMED, WAITS } from './facts.ts';
import { itemTransaction } from './feed.ts';
import { fusesFor } from './fuse.ts';
import { giveGo, markStarted } from './go-give.ts';
import { WAKE_HELD } from './wake-hold.ts';

/** SQL: nothing holds the item (aliased `i`) any more, and no session may still resume it. */
export const ANSWERED_FREE = `${ANSWER_WAITS} and i.waiter is null and not ${WAKE_HELD} and not ${WAITS} and not ${ASKED} and ${UNCLAIMED}`;

/** Queues the start of each item an answer starts, inside the fuses; one a fuse holds is asked for again by the next pass. Answers how many it queued. The rule is a costly one to ask, so the worker asks it only while an answer waits (`runsLive`), and an answer asks it of its own item. */
export async function answerPass(ctx: AppContext, orgId?: string, itemId?: string): Promise<number> {
  const due = await ctx.db.query<{ id: string; org_id: string; by: string; scope: string | null; space: string }>(
    `select i.id, i.org_id, i.workspace_id as space, i.answer ->> 'go' as by, coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)) as scope
       from items i where ${ANSWERED_FREE} and ($1::text is null or i.org_id = $1) and ($2::text is null or i.id = $2) and ${inService('i.workspace_id')} order by i.answer ->> 'at' limit 50`,
    [orgId ?? null, itemId ?? null],
  );
  const fuses = new Map<string, Awaited<ReturnType<typeof fusesFor>>>();
  let queued = 0;
  for (const d of due) {
    const whose = `${d.org_id} ${d.by}`;
    if (!fuses.has(whose)) fuses.set(whose, await fusesFor(ctx, d.org_id, d.by));
    if (fuses.get(whose)!.hold({ id: d.id, scope: d.scope, space: d.space })) continue;
    if (await enqueue(ctx.db, { orgId: d.org_id, kind: 'go-pass', payload: { answered: d.id }, dedupeKey: `answer-start:${d.id}` })) queued++;
  }
  return queued;
}

/**
 * Starts the item its person's answer waits to start: a conversation where
 * they run theirs, which begins with the answer. When none opens, the item
 * takes their go all the same, and the check that carries started work tries
 * again and tells them, so an answer never ends in silence.
 */
export async function startAnswered(ctx: AppContext, orgId: string, itemId: string): Promise<void> {
  const row = await maybe<{ key: string; by: string }>(ctx.db, `select i.key, i.answer ->> 'go' as by from items i where i.id = $1 and i.org_id = $2 and ${ANSWERED_FREE}`, [itemId, orgId]);
  const p = row ? await personPrincipal(ctx.db, row.by) : undefined;
  if (!row || !p) return;
  try {
    const r = await startOnItem(ctx, p, row.key, {});
    // The right to start here ended after they answered (VAN-2045): the item holds their go, and waits for a yes.
    if (!r.row) return;
    const from = `sprout:${r.row.id}`;
    ctx.log.info('answer.started', { item: row.key, conversationId: r.row.id, resumed: r.resumed === true });
    // A conversation that rests is woken where it is, with no go of its own to say so.
    if (!r.started)
      await itemTransaction(ctx.db, async (tx) => {
        await given(tx, orgId, itemId, row.by, from);
        await markStarted(tx, orgId, itemId, `${row.key} goes on in its own conversation.`);
      });
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    ctx.log.warn('answer.start.failed', { item: row.key, error: err });
    await itemTransaction(ctx.db, (tx) => given(tx, orgId, itemId, row.by));
  }
}

const given = (tx: Db, orgId: string, itemId: string, by: string, from?: string): Promise<unknown> => giveGo(tx, orgId, itemId, { by, ...(from ? { from, handed: true as const } : {}), words: 'Answered what it waited on.' }, { userId: by, kind: 'person', agentId: null, surface: 'system' });
