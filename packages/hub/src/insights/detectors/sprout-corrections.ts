/**
 * What people turn Sprout back on most (ORC-4024): one card at a time, for
 * the heaviest kind of correction in the last 30 days, to whoever runs the
 * hub. It names the kind and what people wanted, never who, and it is the
 * one work item the hub suggests: a press on it makes the item. No number
 * must be passed (ORC-4024 point 7): two alike are a kind. While the work a
 * card became is open its kind waits, and the next one leads. Corrections
 * that go on after it was done, or after its card was set aside, bring the
 * kind back (point 8).
 */
import type { Detector } from '../detector.ts';

/** Two corrections alike make a kind; one alone is like nothing yet. */
const ALIKE = 2;

const step = (n: number): string => (n >= 20 ? '20 or more' : n >= 10 ? '10 to 19' : n >= 5 ? '5 to 9' : '2 to 4');

export const sproutCorrections: Detector = {
  id: 'sprout-corrections',
  about: 'people keep turning Sprout back for the same reason',
  endsWhenGone: 'reason',
  detect(f) {
    const top = f.corrections.filter((k) => !k.working && k.since >= ALIKE).sort((a, b) => b.since - a.since)[0];
    if (!top) return [];
    return [
      {
        subject: `sprout:${top.id}`,
        scope: null,
        title: `People keep correcting Sprout: ${top.label}`,
        lead: `It came up ${top.since} times ${top.dealt ? `since it was dealt with on ${top.dealt}` : 'in 30 days'}${top.downs && !top.dealt ? `, ${top.downs} with a thumbs down` : ''}. Fix what lets it happen: a tool, what Sprout is handed, or a check. A new instruction is the last thing to try.`,
        severity: top.since >= 10 ? 'high' : top.since >= 5 ? 'medium' : 'low',
        evidence: [...top.said, `In the 30 days before, it came up ${top.before === 1 ? 'once' : `${top.before} times`}.`].map((line) => ({ line, address: 'friction#hub' })),
        facts: { kind: top.id, times: step(top.since), after: top.dealt ?? 'never dealt with' },
      },
    ];
  },
};
