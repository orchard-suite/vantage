/**
 * What each place a conversation runs in takes of a person's picks
 * (ORC-0063): the hub and the shared host's sandbox run Sprout, on the
 * model, the level of thought, and the persona picked; a machine of the
 * person's own runs its own agent, which keeps its own. A conversation
 * takes its picks before its first message, in the start that makes it,
 * and keeps them from then on: the chat shows them, and changes none.
 * The hub reads this table until each place says what it takes itself.
 */
import type { Effort } from './contract.ts';

/** The shared host's name, as a conversation on it names its host. */
export const SHARED_PLACE = 'sandbox';

/** The picks a place takes. The level of thought goes with the model, in the model's menu. */
export interface PlacePicks {
  readonly model: boolean;
  readonly persona: boolean;
}

const SPROUT: PlacePicks = { model: true, persona: true };
const OWN_AGENT: PlacePicks = { model: false, persona: false };

/** What a conversation on `host` takes: empty is the hub, `SHARED_PLACE` the shared host, any other a machine of the person's own. */
export function placePicks(host: string | null | undefined): PlacePicks {
  return !host || host === SHARED_PLACE ? SPROUT : OWN_AGENT;
}

/** The picks a new conversation starts with; none takes the person's defaults. */
export interface StartPicks {
  readonly model?: string | undefined;
  readonly effort?: Effort | undefined;
  readonly persona?: string | undefined;
}

/** The picks a start names for `host`: only those its place takes, and none left empty. */
export function picksFor(host: string | null | undefined, picks: StartPicks): StartPicks {
  const takes = placePicks(host);
  return { ...(takes.model && picks.model ? { model: picks.model } : {}), ...(takes.model && picks.effort ? { effort: picks.effort } : {}), ...(takes.persona && picks.persona ? { persona: picks.persona } : {}) };
}

/** Why a pick is refused once the conversation began. */
export const PICKED_AT_START = 'the model, its level of thought, and the persona are set when the chat begins, and stay as they were';
