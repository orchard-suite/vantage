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
import { dayText } from '../day.ts';
import { escapeHtml } from './html.ts';
import type { CardBtn, PillLook } from './item-acts.ts';
import type { StartStep } from './item-start.ts';

interface Says {
  readonly at: string;
  readonly pill: readonly [string, PillLook];
  readonly say: string;
  readonly say2?: string;
  /** In place of it, where it holds a link. */
  readonly html2?: string;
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

/** Work it waits on whose next step is the reader's, as the page names it. */
interface Yours {
  readonly key: string;
  readonly title: string;
  readonly url: string;
}

/** What of the work it waits on is stuck, and opens from its card: a piece whose next step is the reader's, a step of theirs on it, or a piece that stopped with nobody on it. */
function stuckOn(b: ComesBack, steps: readonly StartStep[], yours: Yours | undefined): { readonly html: string; readonly open: NonNullable<StartStep['open']> } | undefined {
  if (yours) return { html: `<a href="${escapeHtml(yours.url)}">${escapeHtml(yours.title)}</a> ${b.stopped?.includes(yours.key) ? 'stopped, and needs you' : 'needs you'}.`, open: { href: yours.url, label: `Open ${yours.key}` } };
  const mine = steps.find((x) => x.yours && !x.key && x.open);
  if (mine?.open) return { html: `${mine.html}.`, open: mine.open };
  const ended = steps.find((x) => x.key && x.open && b.stopped?.includes(x.key));
  return ended?.open ? { html: `${ended.html} stopped, and nobody is on it.`, open: ended.open } : undefined;
}

/** When it is likely to go on, in one sentence; none with no day to name. */
const likely = (by: string | undefined): string | undefined => {
  const day = by && dayText(by);
  return day && `Likely to start again ${day === 'today' ? day : `by ${day}`}.`;
};

/** The card of an item whose agent comes back once what it waits on ends. `steps` are what is in its way, and `yours` the one piece whose next step is the reader's. */
export function backCard(b: ComesBack, steps: readonly StartStep[] = [], yours?: Yours): Says & { readonly press?: CardBtn } {
  if (b.soon) return { at: 'back', pill: ['Building', 'work'], say: backSays(b), say2: `${backWhen(b)} Nothing for you to do.` };
  const what = b.what ?? 'A job in another system';
  if (b.yes?.mine) return { at: 'back-yours', pill: ['Waits on you', 'blocked'], say: 'Waits on you.', say2: `${what} needs your approval in Orrery.`, ...(b.yes.href ? { press: { kind: 'link' as const, href: b.yes.href, label: 'Review it', tone: 'primary' as const } } : {}) };
  if (b.on === 'yes') return { at: 'back', pill: ['Waits on an approval', 'plain'], say: 'Waits on an approval.', say2: `${what} needs someone else's yes. It starts again by itself.` };
  const stuck = b.on === 'work' ? stuckOn(b, steps, yours) : undefined;
  if (stuck) return { at: 'back-stuck', pill: ['Stuck behind other work', 'stop'], say: 'Stuck behind other work.', html2: `${stuck.html} This starts again by itself once that is done.`, press: { kind: 'link', ...stuck.open, tone: 'primary' } };
  const when = likely(b.by);
  return { at: 'back', pill: ['Waiting on other work', 'blocked'], say: 'Waiting on other work. It starts again by itself.', ...(when ? { say2: when } : {}) };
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
