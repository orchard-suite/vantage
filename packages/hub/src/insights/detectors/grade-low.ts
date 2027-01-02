/**
 * A job Vantage ships graded low here (VAN-3216): a reviewer's mean grade
 * of its runs in the last days is under GRADE_FLOOR, or more than
 * GRADE_DROP under its mean in the weeks before. It needs GRADE_MIN runs
 * graded, so one bad run raises nothing. Its facts are the days and the
 * grade in tenths, so a dismissed finding comes back in another week or
 * lower.
 */
import type { Detector, Finding } from '../detector.ts';

/** A grade under this is low whatever came before. */
export const GRADE_FLOOR = 0.5;
/** How far under its own mean of the weeks before a grade must fall. */
export const GRADE_DROP = 0.2;
/** How many runs must be graded in the days read before a grade says anything. */
export const GRADE_MIN = 3;

const pct = (x: number): string => `${Math.round(x * 100)} of 100`;

export const gradeLow: Detector = {
  id: 'grade-low',
  about: "a job Vantage ships did its work worse than usual here, by its reviewer's grades",
  endsWhenGone: 'reason',
  detect(f) {
    const out: Finding[] = [];
    for (const g of f.grades) {
      if (g.graded < GRADE_MIN) continue;
      const dropped = g.before !== null && g.beforeGraded >= GRADE_MIN && g.grade < g.before - GRADE_DROP;
      if (g.grade >= GRADE_FLOOR && !dropped) continue;
      out.push({
        subject: `job:${g.template}`,
        scope: null,
        title: `The ${g.template} job did its work worse than usual this week`,
        lead: `A reviewer checked ${g.graded} pieces of its work since ${g.since} and gave them ${pct(g.grade)}${g.before !== null ? `. Before that it got ${pct(g.before)}` : ''}. The job's page shows which pieces did badly.`,
        severity: g.grade < GRADE_FLOOR ? 'high' : 'medium',
        evidence: [{ line: `${g.graded} runs graded since ${g.since}: ${pct(g.grade)}${g.before !== null ? `; ${g.beforeGraded} in the weeks before: ${pct(g.before)}` : ''}`, address: `jobs/${g.template}` }],
        facts: { since: g.since, grade: Math.floor(g.grade * 10) / 10 },
      });
    }
    return out;
  },
};
