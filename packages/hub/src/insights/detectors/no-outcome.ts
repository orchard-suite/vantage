/** An open item with no outcome above it, where other items of its kind sit under one (VAN-3067). */
import type { Detector } from '../detector.ts';

export const noOutcome: Detector = {
  id: 'no-outcome',
  about: 'an item serves no outcome',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.roadmaps
      .filter((r) => r.outcomes)
      .flatMap((r) =>
        r.items
          .filter((x) => !x.parent && x.parts === 0)
          .map((x) => ({
            subject: x.key,
            scope: r.scope,
            title: `${x.key} serves no outcome`,
            lead: `Other ${r.kind} items sit under an outcome; this one sits under none. Put it under the outcome it serves.`,
            severity: 'low' as const,
            evidence: [{ line: `${x.key} ${x.title} has no parent and no parts`, address: x.key }],
            facts: { kind: r.kind },
          })),
      ),
};
