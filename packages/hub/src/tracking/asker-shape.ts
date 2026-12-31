/**
 * Who asked for a request (VAN-3155 point 3): the first, whose lane it is
 * in and who alone opens or withdraws it, and everyone who joined it or was
 * added since. Each one after the first is an event of their own, so the
 * history says who came when, and who brought them.
 */
import type { ItemState } from './state.ts';

/** A person asks for the same thing. The event's actor is who joined, or who added them. */
export interface JoinedEvent {
  readonly type: 'joined';
  readonly userId: string;
  /** They were added by someone else, or came with a request that was merged into this one; they joined by themselves when absent. */
  readonly how?: 'added' | 'merged';
  /** The request a merge brought them from, by id. */
  readonly from?: string;
  /** They do not follow it: they had stopped following the request a merge brought them from, or it was closed before it came here. */
  readonly quiet?: true;
}

type Asked = Pick<ItemState, 'askerId' | 'askers'>;

/** Everyone who asked, the first one first. */
export const askersOf = (s: Asked): string[] => [...(s.askerId ? [s.askerId] : []), ...s.askers];

/** Whether a person is one of those who asked. */
export const isAsker = (s: Asked, userId: string | null | undefined): boolean => !!userId && (s.askerId === userId || s.askers.includes(userId));

/** The askers after the first once one more joined, or the first one changed: each once, and never the first. */
export const askersAfter = (s: Asked, joined?: string): readonly string[] => {
  const next = joined && !s.askers.includes(joined) ? [...s.askers, joined] : s.askers;
  return s.askerId && next.includes(s.askerId) ? next.filter((a) => a !== s.askerId) : next;
};

/** The askers who may make the moves an item gives its asker: any of them answers back a closed one, and only the first withdraws an open one or says what it repeats. */
export const askersMoving = (s: Asked & Pick<ItemState, 'class'>): string[] => (s.class === 'done' || s.class === 'parked' ? askersOf(s) : askersOf({ ...s, askers: [] }));

/** How anyone but the asker reads the first asker's name. */
export const ASKER = 'The asker';

/** How anyone but themselves reads the name of a person who asked after the first. */
export const ALSO_ASKED = 'Another asker';

/** What a public reader calls a person who asked; undefined for one who did not. */
export const askerCalled = (s: Asked, userId: string | null | undefined): typeof ASKER | typeof ALSO_ASKED | undefined => (!userId ? undefined : s.askerId === userId ? ASKER : s.askers.includes(userId) ? ALSO_ASKED : undefined);

/** How many asked, in words. */
export const askedText = (n: number): string => `${n ? peopleWords(n) : 'nobody'} asked for it`;

/** A number of people, in words. */
export const peopleWords = (n: number): string => (n === 1 ? '1 person' : `${n} people`);
