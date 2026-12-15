/**
 * A space's setup that nobody used (VAN-3179 point 8): stages no item
 * entered, board views and shared dashboards nobody opened, and saved
 * queries shared in the space that nobody ran, over the window the space reads. One finding per
 * space, for the program's agent to propose the clean-up to the space's
 * leads; the proposal ends it. Once everything is used or gone again, the
 * hub ends the card itself.
 */
import type { Detector } from '../detector.ts';
import { unusedLine } from '../../setup/unused.ts';

export const unusedSetup: Detector = {
  id: 'unused-setup',
  about: "a space's stages, board views, shared saved queries, or shared dashboards went unused",
  endsWhenGone: 'reason',
  detect(f) {
    return f.unused.map((u) => ({
      subject: `${u.workspace}#unused`,
      scope: u.scope,
      title: `${u.name} has ${u.lines.length} piece${u.lines.length === 1 ? '' : 's'} of setup nobody used in ${u.days} days`,
      lead: `Propose the clean-up to the space's leads: one proposal that takes these away, linked came-from this insight (guide#unused-setup).`,
      severity: 'low' as const,
      evidence: u.lines.map((l) => ({ line: unusedLine(l), address: `${u.workspace}#unused` })),
      facts: { unused: u.lines.map((l) => `${l.what}:${l.kind ?? ''}:${l.name}`).sort().join('|') },
    }));
  },
};
