/**
 * A scope that serves a workspace or open work, whose steward names nobody
 * on the hub (VAN-3024): a new item there takes no owner, and an item
 * with no owner is accepted or approved by nobody. One finding per scope,
 * filed in the scope above it, whose steward can fix the tree.
 */
import type { Detector } from '../detector.ts';

export const stewardUnresolved: Detector = {
  id: 'steward-unresolved',
  about: "a scope's steward names nobody on the hub, so what it serves gets no owner",
  // Once the steward names someone, nothing is left to do: the hub ends the card itself.
  endsWhenGone: 'reason',
  detect(f) {
    return f.lostStewards.map((s) => ({
      subject: `scopes/${s.scope}`,
      scope: s.parent,
      title: `${s.name} ${s.steward ? `names ${s.steward} as its steward, who is nobody on the hub` : 'names no steward'}: ${s.ownerless ? `${s.ownerless} open item${s.ownerless === 1 ? ' has' : 's have'} no owner` : 'its new items get no owner'}`,
      severity: s.ownerless ? ('high' as const) : ('medium' as const),
      evidence: [
        { line: s.steward ? `the tree names ${s.steward}; no person holds that address, no team has that slug, and no scope has that id` : 'the tree names no steward', address: `scopes/${s.scope}` },
        ...s.workspaces.slice(0, 7).map((w) => ({ line: `workspace ${w} serves ${s.scope}`, address: w })),
      ],
      facts: { steward: s.steward ?? '', ownerless: s.ownerless > 0 ? 'some' : 'none' },
    }));
  },
};
