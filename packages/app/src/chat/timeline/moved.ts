/**
 * What the conversation says where the hub's engine was replaced under a
 * turn and another copy went on with it (VAN-5033 point 7). Only a chat from
 * when the hub ran chats itself holds such a turn; it reads as it did. T3
 * Code has no such line, so this line is the chat's own.
 */
import type { TurnMove } from '../../../../hub/src/sprout/contract.ts';

export function movedLabel(why: TurnMove, agent: string): string {
  // Handed over, Sprout remembers the turn. After a copy died it remembers none of it, and reads the message again.
  return why === 'stopping' ? `The hub restarted. ${agent} went on from where it was.` : `The hub restarted. ${agent} began this answer again.`;
}
