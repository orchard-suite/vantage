/**
 * An item its roadmap puts after items that wait on it (VAN-3067): in a
 * later horizon (in a draft plan or none while they run), or after them in the same horizon of the same kind. The
 * plan says they start before what they need. One finding for each item
 * that holds others up, however many wait on it: the fix is one move of
 * that item, so it is one card, never one for each item that waits.
 */
import type { Detector, Finding } from '../detector.ts';
import type { WaitTarget } from '../health.ts';

/** The most waiting items a finding lists as evidence; the rest are counted. */
const LISTED = 8;

interface Held {
  readonly w: WaitTarget;
  readonly waiters: { readonly key: string; readonly horizon: string; readonly later: boolean }[];
}

export const waitOrder: Detector = {
  id: 'wait-order',
  about: 'an item is planned after work that waits on it',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.roadmaps.flatMap((r) => {
      const held = new Map<string, Held>();
      for (const x of r.items) {
        const at = x.horizon ? r.horizons.indexOf(x.horizon) : -1;
        if (at < 0) continue;
        for (const w of x.waitsOn) {
          if (!w.open || !w.horizon) continue;
          const there = r.horizons.indexOf(w.horizon);
          const later = there > at;
          const after = there === at && w.sameKind && x.rank !== null && (w.rank === null || w.rank > x.rank);
          if (!later && !after) continue;
          (held.get(w.key) ?? held.set(w.key, { w, waiters: [] }).get(w.key)!).waiters.push({ key: x.key, horizon: x.horizon!, later });
        }
      }
      return [...held.values()].map(({ w, waiters }): Finding => {
        const keys = waiters.map((x) => x.key).sort();
        const one = waiters.length === 1;
        const them = one ? keys[0]! : 'them';
        // The soonest horizon any of them is planned in: where the item they wait on would have to move to.
        const first = r.horizons[Math.min(...waiters.map((x) => r.horizons.indexOf(x.horizon)))]!;
        const cannot = `${one ? keys[0]! : 'They'} cannot start before ${w.key}.`;
        return {
          subject: `${w.key} holds work up`,
          scope: r.scope,
          // The title names only the item to move, so its own title fits whole; the lead and the evidence name what waits.
          title: one ? `${w.key} is planned too late for the item that waits on it` : `${w.key} is planned too late for the ${waiters.length} items that wait on it`,
          lead: waiters.some((x) => x.later) ? `${cannot} ${first === 'now' ? `Add ${w.key} to the running plan ${them === 'them' ? 'they are' : 'it is'} in` : `Put ${w.key} in the draft plan ${them === 'them' ? 'they are' : 'it is'} in`}, or take ${them} out of ${one ? 'its' : 'their'} plan.` : `${cannot} Place ${w.key} before ${them}.`,
          severity: 'medium',
          evidence: [
            ...keys.slice(0, LISTED).map((k) => ({ line: `${k} waits on ${w.key}`, address: `${k}#links` })),
            ...(keys.length > LISTED ? [{ line: `${keys.length - LISTED} more wait on ${w.key}`, address: `?waits-on: ${w.key}` }] : []),
            { line: `${w.key} is in ${w.horizon}`, address: w.key },
          ],
          facts: { waits: w.horizon!, first, items: keys.join(',') },
        };
      });
    }),
};
