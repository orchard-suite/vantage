/**
 * Words that keep finding nothing in a space (VAN-3127): one finding for
 * each space, for its scope's steward, naming each set of words when the
 * readers of the insight may read them. A new set of words brings a
 * dismissed one back. It ends by itself once the words find something.
 */
import { MISSES_DETECTOR } from '../../searches/rules.ts';
import type { Detector } from '../detector.ts';
import { weekStart } from '../work-facts.ts';

/** How many sets of words one finding names. */
const NAMED = 10;

export const searchMisses: Detector = {
  id: MISSES_DETECTOR,
  about: 'searches in a space keep finding nothing',
  endsWhenGone: 'reason',
  detect(f) {
    return f.searchMisses.map((m) => {
      const n = m.words.length;
      const at = (day: string): string => `analytics/${m.workspace}#week:${weekStart(day)},misses`;
      const last = m.words.map((w) => w.last).sort().at(-1)!;
      const rest = n - NAMED;
      return {
        subject: `${m.workspace}:searches`,
        scope: m.scope,
        title: n === 1 ? `A search in ${m.name} keeps finding nothing${m.named ? `: ${m.words[0]!.said}` : ''}` : `${n} searches in ${m.name} keep finding nothing`,
        lead: 'Write what they look for, or put their words on the page that has it. This ends by itself once the words find something.',
        severity: 'low' as const,
        evidence: m.named
          ? [...m.words.slice(0, NAMED).map((w) => ({ line: `"${w.said}" found nothing ${m.line} times or more`, address: at(w.last) })), ...(rest > 0 ? [{ line: `${rest} more`, address: at(last) }] : [])]
          : [{ line: `${n === 1 ? 'One search' : `${n} searches`} found nothing ${m.line} times or more; the words show to who may open the space`, address: at(last) }],
        facts: { words: m.named ? m.words.map((w) => w.words).join('|') : n },
      };
    });
  },
};
