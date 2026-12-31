/**
 * Spend on a scope rising beyond its trend: the runs of the week under way
 * cost more than half again the mean of the four weeks before it, and more
 * than any of them. Its facts are the week and the rise in steps, so a
 * dismissed finding comes back in another week or at a steeper rise.
 */
import { scopeWords, type Detector, type Finding } from '../detector.ts';

/** How far above the mean of the weeks before a week's spend must be. */
export const SPEND_RISE = 1.5;

const step = (ratio: number): string => (ratio >= 5 ? '5x or more' : ratio >= 3 ? '3x' : ratio >= 2 ? '2x' : '1.5x');

export const spendRise: Detector = {
  id: 'spend-rise',
  about: 'agents cost more than usual in an area',
  detect(f) {
    const out: Finding[] = [];
    for (const s of f.spend) {
      const now = s.amounts[s.amounts.length - 1] ?? 0;
      const before = s.amounts.slice(0, -1);
      if (before.length < 2 || now <= 0) continue;
      const mean = before.reduce((a, b) => a + b, 0) / before.length;
      if (mean <= 0 || now <= mean * SPEND_RISE || now <= Math.max(...before)) continue;
      const week = s.weeks[s.weeks.length - 1]!;
      const money = (x: number): string => `${x.toFixed(2)} ${s.currency}`;
      out.push({
        subject: `${s.scope ?? 'estate'}:${s.currency}`,
        scope: s.scope,
        title: `Agents cost more than usual in ${scopeWords(s.scope, f.scopeNames)} this week`,
        lead: `Agent runs cost ${money(now)} this week. A normal week is about ${money(mean)}. The items below cost the most.`,
        severity: now >= mean * 3 ? 'high' : 'medium',
        evidence: [{ line: s.weeks.map((w, i) => `week of ${w}: ${money(s.amounts[i] ?? 0)}`).join('; '), address: s.scope ? `scopes/${s.scope}` : 'scopes' }, ...s.top.slice(0, 5).map((t) => ({ line: `${t.key}: ${money(t.amount)} this week`, address: `${t.key}#history` }))],
        facts: { week, rise: step(now / mean), currency: s.currency },
      });
    }
    return out;
  },
};
