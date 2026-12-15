/** An accepted record that says what it means for the code, and no item links (VAN-3067): the work it owes is on no roadmap. */
import type { Detector } from '../detector.ts';

export const owedWork: Detector = {
  id: 'owed-work',
  about: 'a decision owes work that no item tracks',
  endsWhenGone: 'reason',
  detect: (f) =>
    f.health.owed.map((r) => ({
      subject: r.record,
      scope: r.scope,
      title: `${r.record} owes work that no item tracks`,
      lead: `It says what it means for the code, but no item links it. File its work under the initiative it serves and link the item to it, or say the work is done.`,
      severity: 'medium' as const,
      evidence: [{ line: `${r.record} ${r.title}, decided ${r.decided}, says what it means for the code`, address: `${r.record}#decision` }],
      facts: { record: r.record },
    })),
};
