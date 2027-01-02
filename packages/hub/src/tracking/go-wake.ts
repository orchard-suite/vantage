/**
 * Who the news of started work wakes (VAN-5041 point 14): one chief of
 * staff conversation, and never a builder. In order:
 *
 * 1. The conversation that gave the go: a Sprout conversation, or a
 *    session on its person's machine.
 * 2. For a go no conversation gave (a press in a browser) on its person's
 *    machine, the standing conversation they named for its program
 *    (ORC-1025).
 * 3. Else the person's Sprout conversation of the day, which always exists
 *    and needs no naming, where a conversation of theirs that names no
 *    place runs.
 *
 * A session that works the item itself (a walk-in, or a run a `handout`
 * gave it) is a builder: the news is its own work, so nothing is woken.
 * The words ride on the wake, never on an item, so a work item is never
 * held for the session that hears its news.
 *
 * News of nothing but what shipped wakes nobody: it is shown in the chat,
 * and starts no turn (VAN-5041 point 15).
 */
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { chiefChat } from '../sprout/chief.ts';
import { dayOfPerson } from '../sprout/day.ts';
import { advance } from '../sprout/hosted.ts';
import { append, conversationById, enqueue as sendToConversation } from '../sprout/store.ts';
import { fromOf, MACHINE, type GoNews } from './go.ts';
import { tellPerson } from './liveness.ts';
import { wakeWords } from './wake-words.ts';
import { standingFor } from './standing-run.ts';
import { foldNews, noteWake, unwakeable } from './wake-outcome.ts';
import type { ProgramFacts } from '../program/facts.ts';
import { WAKE_HOLD_MINUTES, type Seat } from './wake-shape.ts';

/** The work one conversation started, as its wake names it. */
export interface Starter {
  readonly orgId: string;
  /** The person who gave the go. */
  readonly by: string;
  readonly from?: string;
  readonly seat: string;
  readonly scope: string | null;
  /** Its session builds it: a walk-in, or a run a `handout` gave it. */
  readonly builder: boolean;
  /** What the news is about, in words: a plan as a link, or the work they started. */
  readonly about: string;
  /** The item the wake is kept against: the plan, or the first item of the work. */
  readonly carrier: { readonly id: string; readonly key: string };
}

/** The standing conversation that hears news of work no conversation started; none for any other, or where its person named none. */
const standingOf = async (db: Db, s: Pick<Starter, 'orgId' | 'by' | 'from' | 'seat' | 'scope'>): Promise<Awaited<ReturnType<typeof standingFor>>> => (!fromOf(s.from) && s.seat === MACHINE ? standingFor(db, s.orgId, s.by, s.scope) : undefined);

/** The Sprout conversation that hears the news, by its id; none when a session on a machine hears it, or nobody does. */
async function sproutConversation(ctx: AppContext, s: Starter): Promise<string | undefined> {
  if (s.builder) return undefined;
  const from = fromOf(s.from);
  if (from && 'conversation' in from) {
    const row = await conversationById(ctx.db, from.conversation);
    if (!row) return undefined;
    // Once it rolled into history, the person's conversation of the day takes its place.
    const rolled = row.day !== null && row.day !== (await dayOfPerson(ctx, row.user_id, undefined));
    return rolled ? (await chiefChat(ctx, { orgId: row.org_id, userId: row.user_id }, row.model))?.id : row.id;
  }
  if (from || (await standingOf(ctx.db, s))) return undefined;
  return (await chiefChat(ctx, { orgId: s.orgId, userId: s.by }))?.id;
}

/** Wakes the chief of staff in Sprout, where that is who hears it: the news goes to the conversation as a message from the hub, with the lines its chat draws, and its host hears it now. */
export async function wakeHub(ctx: AppContext, s: Starter, news: GoNews): Promise<void> {
  const to = await sproutConversation(ctx, s);
  if (!to) return;
  await sendToConversation(ctx.db, to, wakeWords(s.about, news, true), { scheduled: true, news: news.lines ?? [] });
  await advance(ctx, to);
  ctx.log.info('go.woke', { about: s.carrier.key, conversation: to });
}

/**
 * Shows news in the chief of staff's chat with no turn of its agent's: what
 * shipped. The agent is told of it with its next message
 * (sprout/shipped.ts). A session on a machine draws no such line, so it
 * hears with its next wake.
 */
export async function showHub(ctx: AppContext, s: Starter, news: GoNews): Promise<void> {
  const to = await sproutConversation(ctx, s);
  if (!to || !news.lines?.length) return;
  await append(ctx.db, to, [{ kind: 'news', id: `nws_${randomId()}`, news: news.lines }]);
  // The dock's card and Today read the news again.
  await tellPerson(ctx.db, s.by);
  ctx.log.info('go.shown', { about: s.carrier.key, conversation: to });
}

/**
 * Wakes the chief of staff on its person's machine, where that is who
 * hears it: the session that gave the go, or the standing conversation.
 * The wake keeps the words, and that machine's listener resumes the
 * session with them. News while a wake still holds folds into it.
 */
export async function wakeSession(ctx: AppContext, tx: Db, s: Starter, news: GoNews): Promise<void> {
  if (s.builder) return;
  const from = fromOf(s.from);
  const standing = await standingOf(tx, s);
  const runId = from && 'run' in from ? from.run : standing?.run;
  if (!runId) return;
  const run = await maybe<{ agent_id: string | null; user_id: string | null; seat: Seat | null }>(tx, 'select agent_id, user_id, seat from runs where org_id = $1 and id = $2', [s.orgId, runId]);
  if (!run?.agent_id || !run.user_id) return;
  const message = wakeWords(s.about, news);
  if (await foldNews(tx, { orgId: s.orgId, run: runId, message })) {
    ctx.log.info('go.wake-folded', { about: s.carrier.key, run: runId });
    return;
  }
  const until = new Date(Date.now() + WAKE_HOLD_MINUTES * 60_000).toISOString();
  await noteWake(tx, { orgId: s.orgId, itemId: s.carrier.id, key: s.carrier.key, run: runId, userId: run.user_id, seat: run.seat ?? undefined, until, message });
  ctx.log.info('go.woke', { about: s.carrier.key, run: runId, standing: !!standing, machine: run.seat?.machine, app: run.seat?.app });
}

/** Why no conversation hears the news of work a person started, or none when one does: a session on a machine with no listener, or none named (ORC-1021, ORC-1025, ORC-1027). */
export async function unheard(db: Db, s: Pick<Starter, 'orgId' | 'by' | 'from' | 'seat' | 'scope' | 'builder'>): Promise<string | undefined> {
  const from = fromOf(s.from);
  if (s.builder || (from && 'conversation' in from) || (!from && s.seat !== MACHINE)) return undefined;
  const run = from?.run ?? (await standingOf(db, s))?.run;
  if (!run) return `nothing wakes a conversation with its news: no session started it, and no conversation stands for ${s.scope ?? 'its program'}`;
  const r = await maybe<{ user_id: string | null; seat: Seat | null }>(db, 'select user_id, seat from runs where org_id = $1 and id = $2', [s.orgId, run]);
  const why = r?.user_id ? await unwakeable(db, s.orgId, r.user_id, r.seat ?? undefined) : 'its session acts for no person';
  return why ? `nothing wakes the conversation that ${from ? 'started it' : 'stands for its program'} with its news: ${why}` : undefined;
}

/** What a program holds once the work closes: its next item, and each open item no initiative reaches; or that it holds nothing. */
export function aheadLines(a: Pick<ProgramFacts, 'goal' | 'stray'>): string[] {
  const out: string[] = [];
  if (a.goal) out.push(`${a.goal.key} (${a.goal.title}) is the roadmap's next ${a.goal.start ? `epic, and it begins with ${a.goal.first.key} (${a.goal.first.title})` : 'item'}.`);
  if (a.stray.total) {
    const more = a.stray.total - a.stray.rows.length;
    out.push(`${a.stray.total === 1 ? 'One open item sits' : `${a.stray.total} open items sit`} off the roadmap, where no epic reaches: ${a.stray.rows.map((r) => `${r.key} (${r.title})`).join(', ')}${more > 0 ? `, and ${more} more` : ''}. Sort each under an epic, close it, or name it as your person's to do.`);
  }
  if (!out.length) out.push('The roadmap holds no open item, and no open work sits off it.');
  return out;
}
