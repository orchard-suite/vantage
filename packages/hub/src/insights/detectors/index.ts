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
import { stalePage } from './stale-page.ts';
import { darkSpot } from './dark-spot.ts';

export const DETECTORS: readonly Detector[] = [ticketHold, runTrouble, spendRise, cameBack, waitRise, milestoneLate, standardDeparture, stewardUnresolved, staleReference, doubleKind, sizeOverrun, estimateHigh, waitOrder, waitBroken, nowUnready, seamlessRecord, unusedSetup, cardMisses, gradeLow, frictionWorse, sproutCorrections, codeGap, agingWork, stalePage, darkSpot, undefinedAcronym, samePage, searchMisses];

/**
 * Detectors the hub no longer runs, each with why. A run ends every open
 * insight one raised, dismissed with that reason, so a retired detector
 * leaves nothing in anyone's inbox.
 */
export const RETIRED: Readonly<Record<string, string>> = {
  'owner-load': "A person's load is a fact shown to them in their own work (`@me`), to those who may read numbers about people in analytics (VAN-3094), and to their manager in the catalog, never an insight (VAN-3088).",
  'shipped-open': "Shipped work with lines still open sits in its owner's agents' queue, and the hub keeps its books from commits (VAN-3193, VAN-3195).",
  'no-outcome': 'Where an item is filed is the pick of the agent or the hub that files it, and a flat item is allowed when no epic fits (VAN-3186); the write that files one names the epics to pick from (VAN-3195).',
  'big-unsplit': 'The write that sizes an item XL with no parts tells its writer to split it (VAN-3195).',
  'quiet-item': 'An item that has not changed in two weeks is a fact, shown as the Quiet mark on the item and its plan, found by `is: quiet`, and listed in the program read (VAN-3111). It is never a card for a person (VAN-3205).',
  'owed-work': 'A decision built in its conversation files no item (VAN-3193), so a record with no item is no sign of owed work (VAN-3195).',
};
