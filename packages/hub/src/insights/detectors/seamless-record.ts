/**
 * A record filed since its registry's spine was written that sits on none
 * of the spine's seams (VAN-3067): only an idea that adds or changes a
 * seam needs a record. Any other idea is an item under an outcome.
 */
import type { Detector } from '../detector.ts';

export const seamlessRecord: Detector = {
  id: 'seamless-record',
  about: 'a record changes no seam on the spine',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.seamless.map((r) => ({
      subject: r.record,
      scope: r.scope,
      title: `${r.record} is cited nowhere in the program's design`,
      lead: `Only an idea that adds or changes a seam needs a record. Put it on the seam it changes, or file the idea as an item under its initiative.`,
      severity: 'low' as const,
      evidence: [
        { line: `${r.record} ${r.title}, ${r.status}, decided ${r.decided}`, address: r.record },
        { line: `the spine cites ${r.record} on no seam`, address: r.spine },
      ],
      facts: { record: r.record, status: r.status },
    })),
};
