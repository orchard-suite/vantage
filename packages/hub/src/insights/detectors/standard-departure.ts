/** A line of a scope's standard that departs from another with no exception in force: the machine gate refused the edition, and the last one stays in force. */
import { scopeWords, type Detector } from '../detector.ts';

export const standardDeparture: Detector = {
  id: 'standard-departure',
  about: 'a standard breaks a rule of another with no exception',
  detect(f) {
    return f.departures.map((d) => ({
      subject: `standard/${d.scope}`,
      scope: d.scope === 'estate' ? null : d.scope,
      title: `A change to the standard of ${scopeWords(d.scope === 'estate' ? null : d.scope, f.scopeNames)} was refused`,
      lead: `${d.problems.length} line${d.problems.length === 1 ? ' breaks' : 's break'} a rule from another standard, with no exception written down. Fix ${d.problems.length === 1 ? 'it' : 'them'}, or add an exception.`,
      severity: 'high' as const,
      evidence: d.problems.slice(0, 8).map((p) => ({ line: p, address: `standard/${d.scope}` })),
      facts: { version: d.version, problems: [...d.problems].sort().join(' | ') },
    }));
  },
};
