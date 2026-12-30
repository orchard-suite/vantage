/** What a move sends: the state to move to, and what the move carries. */
import type { KeptPicture } from './answer-pictures.ts';
import type { Audience } from './audience.ts';
import type { MoveValues } from './move-fields.ts';

/** Beside its own fields, a move carries values for the item's (VAN-3175 point 5): labels, owner, and scope, as a put names them. */
export interface MoveInput extends MoveValues {
  readonly to: string;
  readonly note?: string | undefined;
  /** On a request: who the note is for; the team when absent, and a note that resolves or declines it is always public (VAN-3155). */
  readonly audience?: Audience | undefined;
  /** Pictures a person sent with the choice that is this move: they land on the item with it. */
  readonly pictures?: readonly KeptPicture[] | undefined;
  readonly revision?: string | undefined;
  /** The day the work was done, YYYY-MM-DD, on a report-done move only: an attestation, never proof (VAN-3038). */
  readonly on?: string | undefined;
  /** For a proposal: accept every change (true) or the ones named by id; the move to its accepted state carries it (VAN-3028). */
  readonly accept?: true | readonly string[] | undefined;
}
