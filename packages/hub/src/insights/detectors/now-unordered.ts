/** A kind whose nearest horizon holds several items and no order (VAN-3067): agents take its work oldest first, not in the order its owner wants. */
import { listAddress } from '../../text/address.ts';
import type { Detector } from '../detector.ts';

export const nowUnordered: Detector = {
  id: 'now-unordered',
  about: 'the work planned for now has no order',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.roadmaps.flatMap((r) => {
      const now = r.items.filter((x) => x.horizon === r.horizons[0]);
      if (now.length < 2 || now.some((x) => x.rank !== null)) return [];
      return [
        {
          subject: `${r.kind}#${r.horizons[0]}`,
          scope: r.scope,
          title: `${r.name} has ${now.length} items in ${r.horizons[0]} and no order`,
          lead: 'Agents take them oldest first. Place them in the order they should be done.',
          severity: 'low' as const,
          evidence: [{ line: `${now.map((x) => x.key).join(', ')} are in ${r.horizons[0]}, none placed`, address: listAddress(r.kind) }],
          facts: { items: now.length },
        },
      ];
    }),
};
