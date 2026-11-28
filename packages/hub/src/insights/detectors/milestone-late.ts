/** A milestone whose forecast passed its date: its 85th percentile lands after the day it is due. */
import type { Detector } from '../detector.ts';

export const milestoneLate: Detector = {
  id: 'milestone-late',
  about: "a milestone's forecast passes its date",
  detect(f) {
    return f.milestones
      .filter((m) => m.p85 > m.date)
      .map((m) => ({
        subject: m.key,
        scope: m.scope,
        title: `${m.key} is forecast to land by ${m.p85} at the 85th percentile, after its date ${m.date}`,
        severity: 'high' as const,
        evidence: [{ line: `forecast 85% by ${m.p85}; due ${m.date}`, address: `${m.key}#forecast` }],
        facts: { date: m.date, p85: m.p85 },
      }));
  },
};
