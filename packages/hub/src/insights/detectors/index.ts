/** Every detector the hub runs, in the order it runs them. A new detector is one file here and its fixture tests. */
import type { Detector } from '../detector.ts';
import { ticketHold } from './ticket-hold.ts';
import { runTrouble } from './run-trouble.ts';
import { spendRise } from './spend-rise.ts';
import { cameBack } from './came-back.ts';
import { waitRise } from './wait-rise.ts';
import { milestoneLate } from './milestone-late.ts';
import { quietItem } from './quiet-item.ts';
import { standardDeparture } from './standard-departure.ts';
import { stewardUnresolved } from './steward-unresolved.ts';
import { staleReference } from './stale-reference.ts';
import { doubleKind } from './double-kind.ts';
import { sizeOverrun } from './size-overrun.ts';
import { estimateHigh } from './estimate-high.ts';
import { owedWork } from './owed-work.ts';
import { shippedOpen } from './shipped-open.ts';
import { noOutcome } from './no-outcome.ts';
import { bigUnsplit } from './big-unsplit.ts';
import { waitOrder } from './wait-order.ts';
import { waitBroken } from './wait-broken.ts';
import { nowUnready } from './now-unready.ts';
import { nowUnordered } from './now-unordered.ts';
import { seamlessRecord } from './seamless-record.ts';
import { cardMisses } from './card-misses.ts';
import { unusedSetup } from './unused-setup.ts';

export const DETECTORS: readonly Detector[] = [ticketHold, runTrouble, spendRise, cameBack, waitRise, milestoneLate, quietItem, standardDeparture, stewardUnresolved, staleReference, doubleKind, sizeOverrun, estimateHigh, owedWork, shippedOpen, noOutcome, bigUnsplit, waitOrder, waitBroken, nowUnready, nowUnordered, seamlessRecord, unusedSetup, cardMisses];

/**
 * Detectors the hub no longer runs, each with why. A run ends every open
 * insight one raised, dismissed with that reason, so a retired detector
 * leaves nothing in anyone's inbox.
 */
export const RETIRED: Readonly<Record<string, string>> = {
  'owner-load': "A person's load is a fact shown to them on My work, to those who may read numbers about people in analytics (VAN-3094), and to their manager in the catalog, never an insight (VAN-3088).",
};
