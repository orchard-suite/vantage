/** Pages of one space that say the same thing word for word (VANW-267): one finding a space. Its act is to keep one of each and link to it, so a change is made once. */
import type { Detector, SameText } from '../detector.ts';

/** How many sets of pages one finding names. */
const NAMED_MAX = 20;
/** How many pages of a set one line names. */
const PAGES_MAX = 4;

/** A page by its title, with its address where another of the set has the same title. */
const named = (set: SameText['groups'][number]) => (x: SameText['groups'][number][number]): string => (set.some((o) => o !== x && o.title === x.title) ? `${x.title} (${x.address})` : x.title);

export const samePage: Detector = {
  id: 'same-page',
  about: 'pages of one space say the same thing word for word',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.sameTexts.map((s) => {
      const n = s.groups.length;
      const more = n - NAMED_MAX;
      return {
        subject: `${s.workspace}#same-pages`,
        scope: s.scope,
        title: n === 1 ? `${s.name} has ${s.groups[0]!.length} pages that say the same thing: ${s.groups[0]![0]!.title}` : `${s.name} has ${n} sets of pages that say the same thing`,
        lead: 'Keep one of each, and link to it from where the others were. Then a change is made once.',
        severity: 'low' as const,
        evidence: [
          ...s.groups.slice(0, NAMED_MAX).map((g) => ({ line: `${g.slice(0, PAGES_MAX).map(named(g)).join(' and ')}${g.length > PAGES_MAX ? `, and ${g.length - PAGES_MAX} more` : ''}`, address: g[0]!.address })),
          ...(more > 0 ? [{ line: `${more} more sets`, address: s.workspace }] : []),
        ],
        facts: { sets: s.groups.map((g) => g.map((x) => x.address).join('=')).join(',') },
      };
    }),
};
