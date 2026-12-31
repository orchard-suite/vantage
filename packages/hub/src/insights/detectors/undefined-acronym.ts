/** Acronyms a space's pages use that no glossary reaching it defines (VANW-267): one finding a space, the most used first. Its act is to define them on a glossary page. */
import type { Detector } from '../detector.ts';

/** How many acronyms one finding names. */
const NAMED_MAX = 20;
/** How many a title names. */
const TITLED = 3;

export const undefinedAcronym: Detector = {
  id: 'undefined-acronym',
  about: 'pages use acronyms no glossary defines',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.undefinedWords.map((s) => {
      const n = s.words.length;
      const names = s.words.slice(0, TITLED).map((w) => w.word);
      const more = n - NAMED_MAX;
      return {
        subject: `${s.workspace}#acronyms`,
        scope: s.scope,
        title: `${s.name} uses ${n === 1 ? 'a short form' : `${n} short forms`} it never explains: ${names.join(', ')}${n > names.length ? ', and more' : ''}`,
        lead: 'Define each on a glossary page. Every page that uses it then links to what it means.',
        severity: 'low' as const,
        evidence: [
          ...s.words.slice(0, NAMED_MAX).map((w) => ({ line: `${w.word} is used on ${w.pages.length === 1 ? w.pages[0]!.title : `${w.pages.length} pages, first ${w.pages[0]!.title}`}`, address: w.pages[0]!.address })),
          ...(more > 0 ? [{ line: `${more} more, used on fewer pages`, address: s.workspace }] : []),
        ],
        // A finding someone set aside comes back once twice as many are undefined.
        facts: { doubled: Math.floor(Math.log2(n)) },
      };
    }),
};
