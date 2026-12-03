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
      title: `${s.name} has nobody in charge${s.ownerless ? `, so ${s.ownerless} open item${s.ownerless === 1 ? ' has' : 's have'} no owner` : ''}`,
      lead: `${!s.steward ? 'Nobody is set as its steward' : s.namesScope ? `Its steward is set to ${s.steward}, which has nobody in charge either` : `Its steward is set to ${s.steward}, who is not on the hub`}, so new work here gets no owner. Set a person or a team as its steward.`,
      severity: s.ownerless ? ('high' as const) : ('medium' as const),
      evidence: [
        { line: !s.steward ? 'no steward is set' : s.namesScope ? `the steward is ${s.steward}, which has nobody in charge` : `the steward is ${s.steward}, which is no person, team, or scope on the hub`, address: `scopes/${s.scope}` },
        ...s.namedBy.map((n) => ({ line: `${n} points to it for its steward, so it has nobody either`, address: `scopes/${s.scope}` })),
        ...s.workspaces.slice(0, 7).map((w) => ({ line: `space ${w} belongs to it`, address: w })),
      ],
      facts: { steward: s.steward ?? '', ownerless: s.ownerless > 0 ? 'some' : 'none' },
    }));
  },
};
