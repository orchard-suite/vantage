/** An open item of the largest size with no parts (VAN-3067): too big for one sitting, and not split. */
import type { Detector } from '../detector.ts';

/** The size that must be split into parts. */
export const SPLIT_SIZE = 'XL';

export const bigUnsplit: Detector = {
  id: 'big-unsplit',
  about: 'an XL item has no parts',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.roadmaps.flatMap((r) =>
      r.items
        .filter((x) => x.size === SPLIT_SIZE && x.parts === 0)
        .map((x) => ({
          subject: x.key,
          scope: r.scope,
          title: `${x.key} is ${SPLIT_SIZE} and has no parts`,
          lead: 'Work this size takes more than one sitting. Split it into parts that each fit one.',
          severity: 'low' as const,
          evidence: [{ line: `${x.key} ${x.title}: size ${SPLIT_SIZE}, no parts`, address: x.key }],
          facts: { size: SPLIT_SIZE },
        })),
    ),
};
