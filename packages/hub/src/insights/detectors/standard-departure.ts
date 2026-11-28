/** A line of a scope's standard that departs from another with no exception in force: the machine gate refused the edition, and the last one stays in force. */
import type { Detector } from '../detector.ts';

export const standardDeparture: Detector = {
  id: 'standard-departure',
  about: 'a line of a standard departs from another with no exception',
  detect(f) {
    return f.departures.map((d) => ({
      subject: `standard/${d.scope}`,
      scope: d.scope === 'estate' ? null : d.scope,
      title: `standard/${d.scope} edition ${d.version} is refused: ${d.problems.length} line${d.problems.length === 1 ? ' departs' : 's depart'} with no exception`,
      severity: 'high' as const,
      evidence: d.problems.slice(0, 8).map((p) => ({ line: p, address: `standard/${d.scope}` })),
      facts: { version: d.version, problems: [...d.problems].sort().join(' | ') },
    }));
  },
};
