/**
 * Items that stand apart from their code (VAN-3170 point 4), on kinds whose
 * people move them: the code got further than the item, the item says more
 * than its code, or work is done with nothing to show for it. One finding
 * for each space. It moves nothing, blocks nothing, and files no work. Its
 * facts are how many of each, in steps that double, so a dismissed one
 * comes back only when there are many more.
 */
import type { Detector } from '../detector.ts';
import type { CodeGap } from '../code-gaps.ts';

/** How many items one finding names. */
const NAMED = 10;

const step = (n: number): number => (n ? 2 ** Math.floor(Math.log2(n)) : 0);

const line = (x: CodeGap): string => (x.gap === 'bare' ? `${x.key} is ${x.state}, and names no code or other proof` : `${x.key} is ${x.state}, and its code is ${x.code ?? 'not there'}`);

export const codeGap: Detector = {
  id: 'code-gap',
  about: 'items stand behind or ahead of their code, where people move them',
  endsWhenGone: 'reason',
  detect(f) {
    return f.codeGaps.map((g) => {
      const n = (gap: CodeGap['gap']): number => g.items.filter((x) => x.gap === gap).length;
      const one = g.items.length === 1;
      const rest = g.items.length - NAMED;
      return {
        subject: `${g.workspace}:code`,
        scope: g.scope,
        title: one ? `${g.items[0]!.key} in ${g.name} does not match its code` : `${g.items.length} items in ${g.name} do not match their code`,
        lead: one ? 'Move it to where the work is, or leave it: nothing waits on this.' : 'Move each to where the work is, or leave them: nothing waits on this.',
        severity: 'low' as const,
        evidence: [...g.items.slice(0, NAMED).map((x) => ({ line: line(x), address: x.key })), ...(rest > 0 ? [{ line: `${rest} more`, address: g.workspace }] : [])],
        facts: { behind: step(n('behind')), ahead: step(n('ahead')), bare: step(n('bare')) },
      };
    });
  },
};
