/** A milestone whose forecast passed its date: its 85th percentile lands after the day it is due. */
import type { Detector } from '../detector.ts';

export const milestoneLate: Detector = {
  id: 'milestone-late',
  about: 'a milestone will probably be late',
  detect(f) {
    return f.milestones
      .filter((m) => m.p85 > m.date)
      .map((m) => ({
        subject: m.key,
        scope: m.scope,
        title: `The milestone ${m.key} will probably be late`,
        lead: `It is due ${m.date}. At the pace work is going, it will most likely finish by ${m.p85}. Move the date, or cut or speed up the work.`,
        severity: 'high' as const,
        evidence: [{ line: `due ${m.date}; likely done by ${m.p85}`, address: `${m.key}#forecast` }],
        facts: { date: m.date, p85: m.p85 },
      }));
  },
};
