/** Every detector the hub runs, in the order it runs them. A new detector is one file here and its fixture tests. */
import type { Detector } from '../detector.ts';
import { ownerLoad } from './owner-load.ts';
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

export const DETECTORS: readonly Detector[] = [ownerLoad, ticketHold, runTrouble, spendRise, cameBack, waitRise, milestoneLate, quietItem, standardDeparture, stewardUnresolved, staleReference];
