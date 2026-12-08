/** An item in the nearest horizon with no size, or with nothing moving it for a week (VAN-3067): the plan says now, and nothing says how big or how soon. */
import { daysBetween, type Detector, type Finding } from '../detector.ts';

/** How many days an item in the nearest horizon may go without an event. */
export const NOW_STILL_DAYS = 7;

export const nowUnready: Detector = {
  id: 'now-unready',
  about: 'an item planned for now has no size, or nothing moves it',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.roadmaps.flatMap((r) =>
      r.items
        .filter((x) => x.horizon === r.horizons[0])
        .flatMap((x): Finding[] => {
          const unsized = r.sized && !x.size;
          const still = daysBetween(x.last, f.today) >= NOW_STILL_DAYS;
          if (!unsized && !still) return [];
          const why = [unsized ? 'has no size' : '', still ? `has not changed since ${x.last}` : ''].filter(Boolean).join(' and ');
          return [
            {
              subject: x.key,
              scope: r.scope,
              title: `${x.key} is planned for ${x.horizon} but ${why}`,
              lead: [unsized ? 'Size it, so the forecast can count it.' : '', still ? `Start it, give it to an agent, or move it out of ${x.horizon}.` : ''].filter(Boolean).join(' '),
              severity: 'low',
              evidence: [...(unsized ? [{ line: `${x.key} has no size`, address: x.key }] : []), ...(still ? [{ line: `last changed on ${x.last}`, address: `${x.key}#history` }] : [])],
              facts: { unsized: unsized ? 1 : 0, still: still ? 1 : 0 },
            },
          ];
        }),
    ),
};
