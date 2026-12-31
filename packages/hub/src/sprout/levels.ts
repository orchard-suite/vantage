/**
 * The levels Sprout's model thinks at, in words, and which one a pick
 * comes to where the model or an admin offers fewer. The hub's pages, the
 * chat, and what the hub tells a host all read it here, so a chat shows
 * the level it runs at.
 */
import { EFFORTS, type Effort } from './contract.ts';

export const EFFORT_LABELS: Readonly<Record<Effort, string>> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };

export const EFFORT_DESCRIPTIONS: Readonly<Record<Effort, string>> = {
  low: 'Answers fast and thinks little.',
  medium: 'Thinks some before it answers.',
  high: 'Thinks hard before it answers.',
  xhigh: 'Thinks harder, for work with many steps.',
  max: 'Thinks as long as it needs. Slow, and costs the most.',
};

/** The level a pick runs at among those offered: itself, else the strongest one below it, else the weakest above. None picked, or none offered, is the model's own default. */
export function effortOn(offered: readonly Effort[], picked: Effort | undefined): Effort | undefined {
  if (picked === undefined) return undefined;
  const at = EFFORTS.indexOf(picked);
  const on = EFFORTS.filter((e) => offered.includes(e));
  return on.findLast((e) => EFFORTS.indexOf(e) <= at) ?? on[0];
}
