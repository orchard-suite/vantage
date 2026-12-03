/**
 * A scope that serves a workspace or open work, whose steward names nobody
 * on the hub (VAN-3024): a new item there takes no owner, and an item
 * with no owner is accepted or approved by nobody. One finding per missing
 * steward, filed in the scope above it, whose steward can fix the tree: a
 * scope that names such a scope as its steward folds into its finding, and
 * a top scope that names no steward is the admins' to hold (VAN-3100).
 */
import type { Detector } from '../detector.ts';

export const stewardUnresolved: Detector = {
  id: 'steward-unresolved',
  about: 'an area has nobody in charge, so its work gets no owner',
  // Once the steward names someone, nothing is left to do: the hub ends the card itself.
  endsWhenGone: 'reason',
  detect(f) {
    return f.lostStewards.map((s) => ({
      subject: `scopes/${s.scope}`,
      scope: s.parent,
      title: `${s.name} has no lead${s.ownerless ? `, so ${s.ownerless} open item${s.ownerless === 1 ? ' has' : 's have'} no owner` : ''}`,
      lead: `${!s.steward ? 'Nobody is set as its lead' : s.namesScope ? `Its lead is set to ${s.steward}, which has no lead either` : `Its lead is set to ${s.steward}, who is not in Vantage`}, so new work here gets no owner. Set a person or a team as its lead.`,
      severity: s.ownerless ? ('high' as const) : ('medium' as const),
      evidence: [
        { line: !s.steward ? 'no lead is set' : s.namesScope ? `the lead is ${s.steward}, which has no lead` : `the lead is ${s.steward}, which is no person, team, or area in Vantage`, address: `scopes/${s.scope}` },
        ...s.namedBy.map((n) => ({ line: `${n} points to it for its lead, so it has no lead either`, address: `scopes/${s.scope}` })),
        ...s.workspaces.slice(0, 7).map((w) => ({ line: `space ${w} belongs to it`, address: w })),
      ],
      facts: { steward: s.steward ?? '', ownerless: s.ownerless > 0 ? 'some' : 'none' },
    }));
  },
};
