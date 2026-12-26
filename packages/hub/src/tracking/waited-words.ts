/**
 * How a wait on something outside an item ended, in words: a catalog run
 * (ORC-1019), a release or a pipeline, or a record's ruling (VAN-3156). It imports only a type, so the
 * history's text, which the app draws too, can say it.
 */
import type { EventData } from './state.ts';

/** How a wait ended, in words, by the state its source gave; one ending well that is not here "ended well". */
const ENDING: Readonly<Record<string, string>> = {
  failed: 'failed',
  unknown: 'ended and its runner could not say how',
  declined: 'was declined',
  cancelled: 'was cancelled',
  returned: 'was sent back',
  unseen: 'can no longer be read there, so nothing will say when it ends',
  released: 'came out',
  passed: 'passed',
  gone: 'will not come',
  accepted: 'was accepted',
  deprecated: 'was deprecated',
  superseded: 'was superseded',
};

/** How the thing an item waited on ended, as a card, a history line, and a question say it. */
export const endedWords = (d: Pick<Extract<EventData, { type: 'waited' }>, 'state' | 'well'>): string => ENDING[d.state] ?? (d.well ? 'ended well' : `ended ${d.state}`);
