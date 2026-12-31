/**
 * What an item's page says while its agent is away and comes back by
 * itself (VAN-5085): on its way now, starting up behind a job that is
 * already under way, or waiting for a person's yes or for other work.
 * Nobody has to resume it, so no such card has a Resume.
 */
import type { ComesBack } from '../tracking/waking.ts';
import type { Card } from '../tracking/read.ts';
import type { PillLook } from './item-acts.ts';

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
export const backCard = (b: ComesBack): Says => ({ at: 'back', pill: b.soon ? ['Building', 'work'] : ['Waiting', 'plain'], say: backSays(b), say2: `${backWhen(b)}${b.soon ? ' Nothing for you to do.' : ''}` });
