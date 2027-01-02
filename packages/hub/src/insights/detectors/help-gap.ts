/**
 * A question no help page answers (VAN-3155 point 6): one finding for each
 * thing people ask, filed in the space that answers it, which names the
 * page to write. Written, the next person who asks is answered at once.
 */
import type { Detector } from '../detector.ts';

/** How many questions one finding names. */
const NAMED = 10;

export const helpGap: Detector = {
  id: 'help-gap',
  about: 'a person answered a question that no help page answers',
  endsWhenGone: 'reason',
  detect(f) {
    return f.helpGaps.map((g) => {
      const [first] = g.asked;
      return {
        subject: `${first!.key}:help-page`,
        scope: g.scope,
        title: `Help page to write: ${first!.title}`,
        lead: 'No help page answers this question, so a person had to. Write the page, and the next person who asks gets their answer at once.',
        severity: 'low' as const,
        evidence: g.asked.slice(0, NAMED).map((a) => ({ line: `"${a.title}", which a person answered`, address: a.key })),
        // Another person who asks the same is no new fact: the page to write is the same.
        facts: { question: first!.key },
        home: { workspaceId: g.workspaceId, apart: true },
        acts: [`Write the page from the answer on ${first!.key}${g.help ? `, in the help pages at ${g.help}` : ', and name the document it is in as the help pages of the space, in its settings'}. Take out what only the team may read.`, `Then write a public note on ${first!.key} that links the page: this ends by itself.`],
      };
    });
  },
};
