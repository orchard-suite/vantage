/**
 * No ask lives only in a conversation. A finish that tells its person to
 * keep the conversation open says an ask of theirs has no other place: it
 * is lost when the conversation closes. Where the run has no open card on
 * an item that asks its person, the stop hook sends the turn back once,
 * with words that say how to give each step a card.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { runWork } from './go-handout.ts';

/** Whether the run has an open card on some item: a question or a step it asked. */
async function hasCard(ctx: AppContext, orgId: string, run: string): Promise<boolean> {
  return !!(await maybe(ctx.dbRead, `select 1 as x from items i where i.org_id = $1 and i.questions <> '[]'::jsonb and i.questions @> jsonb_build_array(jsonb_build_object('run', $2::text)) limit 1`, [orgId, run]));
}

/** The words that send the turn back, where the run keeps the conversation open with no card for its person; undefined where a card holds the ask. */
export async function askOnlyHere(ctx: AppContext, p: Pick<Principal, 'orgId'>, run: string): Promise<string | undefined> {
  if (await hasCard(ctx, p.orgId, run)) return undefined;
  const work = await runWork(ctx.dbRead, p.orgId, run);
  const where = work.length ? `on the item the work blocks, or on ${work[0]}, the work this conversation started` : 'on the item the work blocks; a job with no item files one first';
  return [
    'Your finish tells your person to keep this conversation open, but no step of theirs has a card, so the ask lives only here and is lost when the conversation closes.',
    `Give every step a place now: vantage_item with task and steps, all of them at once, each with what the person does, how, and needs, ${where}. Each becomes a button on one card in their Inbox.`,
    'Then write the finish again: name where each step waits, and end with "Safe to close this conversation."',
  ].join(' ');
}
