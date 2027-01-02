/** Every detector the hub runs, in the order it runs them. A new detector is one file here and its fixture tests. */
import type { Detector } from '../detector.ts';
import { ticketHold } from './ticket-hold.ts';
import { runTrouble } from './run-trouble.ts';
import { spendRise } from './spend-rise.ts';
import { cameBack } from './came-back.ts';
import { waitRise } from './wait-rise.ts';
import { milestoneLate } from './milestone-late.ts';
import { standardDeparture } from './standard-departure.ts';
import { stewardUnresolved } from './steward-unresolved.ts';
import { staleReference } from './stale-reference.ts';
import { doubleKind } from './double-kind.ts';
import { sizeOverrun } from './size-overrun.ts';
import { estimateHigh } from './estimate-high.ts';
import { waitOrder } from './wait-order.ts';
import { waitBroken } from './wait-broken.ts';
import { nowUnready } from './now-unready.ts';
import { seamlessRecord } from './seamless-record.ts';
import { cardMisses } from './card-misses.ts';
import { unusedSetup } from './unused-setup.ts';
import { gradeLow } from './grade-low.ts';
import { frictionWorse } from './friction-worse.ts';
import { sproutCorrections } from './sprout-corrections.ts';
import { codeGap } from './code-gap.ts';
import { agingWork } from './aging-work.ts';
import { undefinedAcronym } from './undefined-acronym.ts';
import { samePage } from './same-page.ts';
import { searchMisses } from './search-misses.ts';
import { helpGap } from './help-gap.ts';
import { stalePage } from './stale-page.ts';
import { darkSpot } from './dark-spot.ts';

export const DETECTORS: readonly Detector[] = [ticketHold, runTrouble, spendRise, cameBack, waitRise, milestoneLate, standardDeparture, stewardUnresolved, staleReference, doubleKind, sizeOverrun, estimateHigh, waitOrder, waitBroken, nowUnready, seamlessRecord, unusedSetup, cardMisses, gradeLow, frictionWorse, sproutCorrections, codeGap, agingWork, stalePage, darkSpot, undefinedAcronym, samePage, searchMisses, helpGap];

/**
 * Detectors the hub no longer runs, each with why. A run ends every open
 * insight one raised, dismissed with that reason, so a retired detector
 * leaves nothing in anyone's inbox.
 */
export const RETIRED: Readonly<Record<string, string>> = {
  'owner-load': "How much a person has to do is shown to them in their own work, and to those who may see numbers about people.",
  'shipped-open': "Work that shipped with a line still open goes to its owner's agents, who close it.",
  'no-outcome': 'Work may stand by itself when no larger goal fits it.',
  'big-unsplit': 'An agent that sizes work as very large is told to split it then.',
  'quiet-item': 'Work that has not changed in two weeks shows the Quiet mark on its own page and on its plan.',
  'owed-work': 'A decision can be built in the same conversation, so one with no work item may be done already.',
};
