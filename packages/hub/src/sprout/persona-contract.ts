/** What the chat reads of the personas a person's conversations may follow. */

/** The personas a person may pick, as `SproutPersonas` (VAN-5046). */
export const SPROUT_PERSONAS_API = '/api/sprout/personas';

/** The personas open to a person, and the one a new conversation of theirs follows: their default, else the organization's. */
export interface SproutPersonas {
  readonly personas: readonly string[];
  readonly follows: string | null;
  /** What Sprout goes by under each of them that gives it a name of its own. */
  readonly called?: Readonly<Record<string, string>>;
}
