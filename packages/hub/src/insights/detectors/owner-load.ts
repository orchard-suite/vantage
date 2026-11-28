/**
 * An owner holding far more open work than their measured throughput
 * clears: more than eight items, and more than eight weeks of work at the
 * rate they finished items over the window. Its facts are the open count
 * in steps of five and the weekly rate, so one more item does not raise a
 * dismissed finding again.
 */
import type { Detector, Finding } from '../detector.ts';

/** The fewest open items that can be too many. */
export const LOAD_MIN = 8;
/** How many weeks of work at their own rate is too many. */
export const LOAD_WEEKS = 8;

export const ownerLoad: Detector = {
  id: 'owner-load',
  about: 'an owner holds far more open work than their measured throughput',
  detect(f) {
    const out: Finding[] = [];
    for (const o of f.owners) {
      if (o.open <= LOAD_MIN) continue;
      const weeks = o.perWeek > 0 ? o.open / o.perWeek : Infinity;
      if (weeks <= LOAD_WEEKS) continue;
      const rate = Math.round(o.perWeek * 10) / 10;
      out.push({
        subject: o.owner,
        scope: o.scope,
        title: `${o.name} holds ${o.open} open items, ${Number.isFinite(weeks) ? `about ${Math.round(weeks)} weeks of work at their rate` : 'and finished none in the window'}`,
        severity: weeks > LOAD_WEEKS * 2 ? 'high' : 'medium',
        evidence: [
          { line: `${o.open} open items, ${rate} finished a week over the window`, address: o.items[0] ? `${o.items[0].slice(0, o.items[0].lastIndexOf('-'))}#flow` : 'scopes' },
          ...o.items.slice(0, 5).map((k) => ({ line: `open: ${k}`, address: k })),
        ],
        facts: { open: Math.floor(o.open / 5) * 5, perWeek: rate },
      });
    }
    return out;
  },
};
