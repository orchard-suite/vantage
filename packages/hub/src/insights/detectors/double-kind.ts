/**
 * A space that holds two kinds of one job it keeps one kind for (VAN-3103):
 * two request kinds, two risk registers. People file into one and look at
 * the other. One finding per space and job, for the steward of the space's
 * scope to rule which stays; the hub never merges them. Once one is left,
 * the hub ends the card itself.
 */
import type { Detector } from '../detector.ts';

export const doubleKind: Detector = {
  id: 'double-kind',
  about: 'a space has two lists where it should have one',
  endsWhenGone: 'reason',
  detect(f) {
    return f.doubles.map((d) => {
      const empty = d.kinds.filter((k) => k.items === 0);
      return {
        subject: `${d.workspace}#${d.job}`,
        scope: d.scope,
        title: `${d.name} has ${d.kinds.length} ${d.job} lists where it should have one: ${d.kinds.map((k) => k.address).join(', ')}`,
        lead: `A space keeps one ${d.job} list. Pick the one to keep, move the items from the others into it, then delete the others.${empty.length && empty.length < d.kinds.length ? ` ${empty.map((k) => k.address).join(', ')} ${empty.length === 1 ? 'holds' : 'hold'} no items.` : ''}`,
        severity: 'medium' as const,
        evidence: d.kinds.map((k) => ({ line: `${k.name} (${k.address}) holds ${k.items} item${k.items === 1 ? '' : 's'}`, address: k.document })),
        facts: { kinds: d.kinds.map((k) => k.address).join(','), held: d.kinds.map((k) => (k.items ? 'some' : 'none')).join(',') },
      };
    });
  },
};
