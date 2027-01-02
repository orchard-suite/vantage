/**
 * A record filed since its registry's spine was written that sits on none
 * of the spine's seams (VAN-3067): only an idea that adds or changes a
 * seam needs a record. Any other idea is an item under an outcome.
 */
import type { Detector } from '../detector.ts';

export const seamlessRecord: Detector = {
  id: 'seamless-record',
  about: 'nothing in its program points to a decision',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.seamless.map((r) => ({
      subject: r.record,
      scope: r.scope,
      title: `Nothing in its program points to the decision ${r.record}`,
      lead: 'A decision nobody can find is not followed. Link it to the part of the program it changes, or make it a piece of work instead.',
      severity: 'low' as const,
      evidence: [
        { line: `${r.record} ${r.title}, ${r.status}, decided ${r.decided}`, address: r.record },
        { line: `no part of the program names ${r.record}`, address: r.spine },
      ],
      facts: { record: r.record, status: r.status },
    })),
};
