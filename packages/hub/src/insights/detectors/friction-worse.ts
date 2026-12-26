/**
 * A friction point worse than the day it was named (VAN-3196): the hub's
 * last three whole days, summed, hold it worse than its start by more
 * than its smallest move and by more than a fifth. One card for each
 * point goes to the steward of the point's scope, or the hub's when it
 * names none, and names the point and what changed. It ends by itself
 * once the point is back. Its facts are the point and how far worse in
 * steps, so a card set aside comes back only at a steeper climb. A
 * number on the watch list raises the same card, which says what it is
 * held to, the day it went past that, and the release the hub ran then.
 */
import type { PointWorse } from '../../friction/point-watch.ts';
import type { Detector } from '../detector.ts';

const watchedLead = (w: PointWorse, on: NonNullable<PointWorse['watch']>): string =>
  `It is ${on.heldTo}, and has been past that every day it was counted since ${on.turned}: ${w.now} over the last three.${on.release ? ` The hub ran ${on.release} that day, so start with what that release changed.` : ''} ${w.namedBy} put it on the watch list.`;

export const frictionWorse: Detector = {
  id: 'friction-worse',
  about: 'a friction point got worse than the day it was named',
  endsWhenGone: 'reason',
  detect(f) {
    return f.frictionWorse.map((w) => ({
      subject: `friction:${w.slug}`,
      scope: w.scope,
      title: `${w.watch ? 'A watched number went bad' : 'Friction got worse'}: ${w.costs.charAt(0).toLowerCase()}${w.costs.slice(1)}`,
      lead: w.watch ? watchedLead(w, w.watch) : `It was ${w.start} a day when ${w.namedBy} named it on ${w.startDay}, and is ${w.now} a day over the last three days.${w.fixedBy ? ` ${w.fixedBy} is the work that fixes it.` : ''} Find what changed: a release or a change to the rules agents load is marked on its chart.`,
      severity: w.step === '3x or more' ? ('high' as const) : w.step === 'a fifth' ? ('low' as const) : ('medium' as const),
      evidence: [{ line: w.watch ? `${w.slug}: ${w.now} now, ${w.watch.heldTo}` : `${w.slug}: ${w.start} when named, ${w.now} now`, address: `friction/points/${w.slug}` }, ...(w.fixedBy ? [{ line: 'the work that fixes it', address: w.fixedBy }] : [])],
      facts: { point: w.slug, worse: w.step },
    }));
  },
};
