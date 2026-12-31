/**
 * Sprout's face for what a conversation is doing (VAN-5025). The drawing is
 * the suite's own (`@orchard-suite/ui/sprout`), one on every Orchard app's
 * button and in the dock: two leaves on a stem, in one color, clear at the
 * size of a letter. It moves once when its state changes and is then still.
 */
import type { ConversationState } from '../../../hub/src/sprout/contract.ts';
import { FACE_SAYS, SproutFace, type FaceState } from '@orchard-suite/ui/sprout';

export { FACE_SAYS, SproutFace, type FaceState };

/**
 * The face for the dock: what the conversation is doing comes first, then
 * whether the person handed it a thing, then whether the dock is open.
 * Waiting on the person reads as done: Sprout's part is over until they answer.
 */
export function faceOf(state: ConversationState | undefined, open: boolean, handed: boolean): FaceState {
  if (state === 'working') return 'working';
  if (state === 'failed') return 'failed';
  if (handed) return 'turned';
  if (state === 'done' || state === 'waiting') return open ? 'opened' : 'done';
  return open ? 'opened' : 'resting';
}
