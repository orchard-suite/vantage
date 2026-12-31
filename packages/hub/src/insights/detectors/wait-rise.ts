/**
 * Waits on people rising (VAN-3081): asks and approvals in a scope waited,
 * at the median, twice as long in the week under way as over the four
 * weeks before, with at least WAIT_RISE_MIN waits this week. Its facts are
 * the week and the rise in steps.
 */
import { scopeWords, type Detector } from '../detector.ts';
import { tookText } from '../../tracking/runs-text.ts';

/** How many waits the week under way needs before its median says anything. */
export const WAIT_RISE_MIN = 3;

const step = (ratio: number): string => (ratio >= 5 ? '5x or more' : ratio >= 3 ? '3x' : '2x');

export const waitRise: Detector = {
  id: 'wait-rise',
  about: 'questions and approvals wait twice as long as they did',
  detect(f) {
    return f.waits
      .filter((w) => w.waits >= WAIT_RISE_MIN && w.before > 0 && w.now >= w.before * 2)
      .map((w) => ({
        subject: `${w.scope ?? 'estate'}:waits`,
        scope: w.scope,
        title: `Questions and approvals in ${scopeWords(w.scope, f.scopeNames)} wait twice as long now`,
        lead: `This week a typical one waited ${tookText(w.now)}. Before, it was ${tookText(w.before)}. Someone may be overloaded or away.`,
        severity: w.now >= w.before * 4 ? ('high' as const) : ('medium' as const),
        evidence: [{ line: `${w.waits} this week, ${w.waitsBefore} in the four weeks before`, address: `analytics/${w.scope ?? 'estate'}#week:${w.week}` }],
        facts: { week: w.week, rise: step(w.now / w.before) },
      }));
  },
};
