/**
 * Open work older than most finished work like it (VAN-3055): under way
 * past the 85th percentile of the cycle times its scope and kind took. One
 * finding for each scope and kind names every such item, so a team with
 * many reads one card. Its act is to finish, split, unblock, or drop them.
 */
import { listAddress } from '../../text/address.ts';
import { FLOW_WINDOW_DAYS } from '../../forecast/flow.ts';
import type { Detector } from '../detector.ts';

/** How many items one finding names by key. */
const NAMED_MAX = 30;

export const agingWork: Detector = {
  id: 'aging-work',
  about: 'work under way is older than most finished work like it',
  detect: (f) =>
    f.aging.map((a) => {
      const n = a.items.length;
      const days = `${a.days} day${a.days === 1 ? '' : 's'}`;
      const like = a.parts ? 'items with parts' : 'items';
      const more = n - NAMED_MAX;
      return {
        subject: `${a.scope ?? ''}:${a.kind}:${a.parts ? 'parts' : 'single'}`,
        scope: a.scope,
        title: n === 1 ? `${a.items[0]!.key} has been under way longer than most finished work like it took` : `${n} ${like} in ${a.name} have been under way longer than most finished ones took`,
        lead: `Of the ${like} in ${a.name} that finished here in the last ${FLOW_WINDOW_DAYS} days, 85 percent took ${days} or less from start to done. ${n === 1 ? 'This one has' : 'These have'} taken longer. Finish ${n === 1 ? 'it' : 'each one'}, split it, clear what is in its way, or drop it.`,
        severity: 'low' as const,
        evidence: [
          ...a.items.slice(0, NAMED_MAX).map((x) => ({ line: `${x.key} began ${x.began} and passed ${days} on ${x.passed}`, address: `${x.key}#history` })),
          ...(more > 0 ? [{ line: `${more} more, newer than these`, address: listAddress(a.kind) }] : []),
        ],
        // A finding someone set aside comes back once twice as many items are past the line.
        facts: { kind: a.kind, parts: a.parts ? 1 : 0, doubled: Math.floor(Math.log2(n)) },
      };
    }),
  endsWhenGone: 'reason',
};
