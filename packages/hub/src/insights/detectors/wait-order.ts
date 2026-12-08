/**
 * An item that waits on one its roadmap puts later (VAN-3067): in a later
 * horizon, or after it in the same horizon of the same kind. The plan says
 * it starts before what it needs.
 */
import type { Detector, Finding } from '../detector.ts';

export const waitOrder: Detector = {
  id: 'wait-order',
  about: 'an item is planned before what it waits on',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.roadmaps.flatMap((r) =>
      r.items.flatMap((x): Finding[] => {
        const at = x.horizon ? r.horizons.indexOf(x.horizon) : -1;
        if (at < 0) return [];
        return x.waitsOn
          .filter((w) => w.open && w.horizon)
          .flatMap((w): Finding[] => {
            const there = r.horizons.indexOf(w.horizon!);
            const later = there > at;
            const after = there === at && w.sameKind && x.rank !== null && (w.rank === null || w.rank > x.rank);
            if (!later && !after) return [];
            return [
              {
                subject: `${x.key} waits on ${w.key}`,
                scope: r.scope,
                title: later ? `${x.key} is in ${x.horizon} but waits on ${w.key}, in ${w.horizon}` : `${x.key} is placed before ${w.key}, which it waits on`,
                lead: later ? `It cannot start before ${w.key}. Move ${w.key} up to ${x.horizon}, or ${x.key} back to ${w.horizon}.` : `It cannot start before ${w.key}. Place ${w.key} before it.`,
                severity: 'medium',
                evidence: [
                  { line: `${x.key} waits on ${w.key}`, address: `${x.key}#links` },
                  { line: `${w.key} is in ${w.horizon}${after ? `, placed after ${x.key}` : ''}`, address: w.key },
                ],
                facts: { horizon: x.horizon!, waits: w.horizon!, order: later ? 'later' : 'after' },
              },
            ];
          });
      }),
    ),
};
