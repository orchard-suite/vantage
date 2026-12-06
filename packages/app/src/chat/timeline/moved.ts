/**
 * What the conversation says where the hub's engine was replaced under a
 * turn and another copy went on with it (VAN-5033 point 7). T3 Code has no
 * such line: its agent runs beside the person, and Sprout's runs in pods
 * that a deploy replaces, so this line is the chat's own.
 */
import type { TurnMove } from '../../../../hub/src/sprout/contract.ts';

export function movedLabel(why: TurnMove): string {
  // Handed over, Sprout remembers the turn. After a copy died it remembers none of it, and reads the message again.
  return why === 'stopping' ? 'The hub restarted. Sprout went on from where it was.' : 'The hub restarted. Sprout began this answer again.';
}
