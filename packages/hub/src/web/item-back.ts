/**
 * What an item's page says while its agent is not at work, and whose move
 * it is (VAN-5085, VAN-5106): on its way back now, starting up behind a job
 * that is already under way, waiting for a person's yes or for other work,
 * or stopped for good until a person says. Only the last one asks for a
 * start; every other comes back by itself, so none has a Resume.
 */
import type { ComesBack } from '../tracking/waking.ts';
import type { Card } from '../tracking/read.ts';
import type { QuestionCard } from '../tracking/questions.ts';
import { STOPPED_HEAD, stopsIn, TRY_AGAIN } from '../tracking/hub-questions.ts';
import type { CardBtn, PillLook } from './item-acts.ts';

interface Says {
  readonly at: string;
  readonly pill: readonly [string, PillLook];
  readonly say: string;
  readonly say2: string;
}

/** Where the agent stands, in one sentence. */
export const backSays = (b: ComesBack): string => (b.soon ? 'The agent is starting back up.' : 'The agent comes back by itself.');

/** What brings the agent back, in one sentence. */
export function backWhen(b: ComesBack): string {
  if (b.on === 'work') return 'It goes on when what it waits on is done.';
  return b.on === 'yes' ? `It goes on after a yes to ${b.what ?? 'a job in another system'}.` : `It goes on when ${b.what ?? 'a job in another system'} finishes.`;
}

/** The card of an item whose waits have ended, and whose agent the hub is handing it to. */
export function wakingCard(w: NonNullable<Card['waking']>): Says {
  const why = w.mine ? 'Your answer is in.' : w.answer ? 'The answer is in.' : 'What it waited on is done.';
  return { at: 'waking', pill: ['Building', 'work'], say: `${why} The agent is picking it up.`, say2: 'Nothing for you to do. If it cannot wake, Start again shows here.' };
}

/** The card of an item whose agent comes back once what it waits on ends. */
export function backCard(b: ComesBack): Says & { readonly press?: CardBtn } {
  if (b.soon) return { at: 'back', pill: ['Building', 'work'], say: backSays(b), say2: `${backWhen(b)} Nothing for you to do.` };
  const what = b.what ?? 'A job in another system';
  if (b.yes?.mine) return { at: 'back-yours', pill: ['Waits on you', 'blocked'], say: 'Waits on you.', say2: `${what} needs your approval in Orrery.`, ...(b.yes.href ? { press: { kind: 'link' as const, href: b.yes.href, label: 'Review it', tone: 'primary' as const } } : {}) };
  if (b.on === 'yes') return { at: 'back', pill: ['Waits on an approval', 'plain'], say: 'Waits on an approval.', say2: `${what} needs someone else's yes. It starts again by itself.` };
  return { at: 'back', pill: ['Waits on other work', 'plain'], say: 'Waits on other work.', say2: 'It starts again by itself.' };
}

/** How often it tried, as a sentence says it. */
const times = (n: number): string => (n === 2 ? 'twice' : `${n} times`);

/** The card of an item the hub starts no more, since each try on it stopped: what happened, and the one press that tries again. Any other question keeps its own card. */
export function stoppedCard(q: QuestionCard): (Says & { readonly press: CardBtn }) | undefined {
  const s = q.header === STOPPED_HEAD ? stopsIn(q.text) : undefined;
  if (!s || !q.choices.some((c) => c.label === TRY_AGAIN)) return undefined;
  const last = s.last ? ` ${s.last.charAt(0).toUpperCase()}${s.last.slice(1)}` : '';
  return { at: 'stopped', pill: ['Stopped, and needs you', 'stop'], say: 'Stopped, and needs you.', say2: `It tried ${times(s.tries)}.${last}`, press: { kind: 'answer', ...(q.id ? { question: q.id } : {}), option: TRY_AGAIN, label: 'Try again', tone: 'primary' } };
}
