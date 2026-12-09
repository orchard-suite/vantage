/**
 * Sprout's face (VAN-5025): two leaves on a stem, in one color, clear at
 * the size of a letter. Each state is its own drawing: resting, opened,
 * turned to the thing handed to it, working, done, and failed. It moves
 * once when its state changes and is then still; a person who asks their
 * system for less motion sees it change with no motion (look-dock.ts).
 * Small, the same drawing is Sprout's mark.
 */
import type { ConversationState } from '../../../hub/src/sprout/contract.ts';

export type FaceState = 'resting' | 'opened' | 'turned' | 'working' | 'done' | 'failed';

export const FACE_SAYS: Readonly<Record<FaceState, string>> = {
  resting: 'Sprout',
  opened: 'Sprout is listening',
  turned: 'Sprout is looking at this page',
  working: 'Sprout is working',
  done: 'Sprout is done',
  failed: 'Sprout could not finish',
};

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

export function SproutFace({ state, size = 20, label }: { readonly state: FaceState; readonly size?: number; readonly label?: string }) {
  return (
    <svg className="sface" data-state={state} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <g className="sf-plant">
        <path className="sf-stem" d="M12 22V11" />
        <path className="sf-l" d="M12 15C8 15 5 12.5 5 8.5C9 8.5 12 11 12 15Z" fill="currentColor" fillOpacity={0.18} />
        <path className="sf-r" d="M12 12C12 8 14.5 5 18.5 5C18.5 9 16 12 12 12Z" fill="currentColor" fillOpacity={0.18} />
        <circle className="sf-bud" cx={12} cy={10} r={1.4} fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}
