/**
 * What a started run tells its person apart from any write of theirs
 * (ORC-0069 point 9): a question the hub asked on an item in a pass of its
 * own, and what a run holds for its person inside its own conversation, a
 * question or an act that waits for their Send. Each is queued by the
 * transaction that wrote it and told once it commits, while it still waits.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { runAsk } from '../notify/ask.ts';
import { runsWait, type RunWaits } from '../sprout/run-waits.ts';
import { clip, type Notice } from './notices.ts';
import { noticeWrite, sendNotices } from './notify-items.ts';
import { stateById } from './state-read.ts';
import type { ItemState } from './state.ts';
import { HUB } from './store.ts';

/** Tells what one job names, unless it was answered first. */
export async function runNotice(ctx: AppContext, orgId: string, payload: Readonly<Record<string, unknown>>): Promise<void> {
  const text = (k: string): string | undefined => (typeof payload[k] === 'string' ? payload[k] : undefined);
  const [item, question, conversation] = [text('item'), text('question'), text('conversation')];
  if (item && question) {
    const s = await stateById(ctx.db, item);
    const q = s?.questions.find((x) => x.id === question);
    if (!s || !q) return;
    const { run, ...asked } = q;
    await Promise.all(await noticeWrite(ctx, HUB, [{ before: s, after: s, data: { ...asked, ...(run ? { run } : {}), type: 'asked' } }]));
    return;
  }
  if (conversation) await tellHeld(ctx, orgId, conversation, { ask: text('ask'), act: text('act') });
}

async function tellHeld(ctx: AppContext, orgId: string, conversation: string, held: { readonly ask: string | undefined; readonly act: string | undefined }): Promise<void> {
  const c = await maybe<{ user_id: string; item_id: string }>(ctx.db, 'select user_id, item_id from sprout_conversations where org_id = $1 and id = $2 and item_id is not null', [orgId, conversation]);
  const s = c && (await stateById(ctx.db, c.item_id));
  if (!c || !s) return;
  const waits = (await runsWait(ctx.db, { orgId, userId: c.user_id }, [c.item_id])).get(c.item_id);
  if (waits?.conversation !== conversation) return;
  const notice = heldNotice(s, c.user_id, waits, held);
  if (notice) await Promise.all(await sendNotices(ctx, s, [notice]));
}

function heldNotice(s: ItemState, person: string, waits: RunWaits, held: { readonly ask: string | undefined; readonly act: string | undefined }): Notice | undefined {
  const ask = waits.ask?.id === held.ask ? waits.ask : undefined;
  if (ask) {
    const words = runAsk(s, waits.conversation, ask.id, ask.body);
    const what = ask.body.kind === 'plan' ? `The agent on ${s.key} has a plan for your yes` : ask.body.kind === 'secret' ? `The agent on ${s.key} needs a secret from you` : `The agent on ${s.key} asks you`;
    return { kind: 'question', to: [person], title: `${what}: ${clip(s.title, 120)}`, text: clip(words.lines.join(' ')), once: `asked:${waits.conversation}:${ask.id}`, ask: words };
  }
  const act = waits.sends.find((a) => a.id === held.act);
  if (!act) return undefined;
  // What it would send is read before it goes, so its card is the only place to press Send.
  return { kind: 'question', to: [person], title: `The agent on ${s.key} waits for your Send: ${clip(s.title, 120)}`, text: clip(`${act.body.title}${act.body.to.length ? `, to ${act.body.to.join(', ')}` : ''}`), once: `held:${act.id}`, at: act.id };
}
