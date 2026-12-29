/**
 * What the agent goes by in a conversation: the name the conversation's
 * persona gives it, else Sprout (VAN-5046 point 2). A persona's name is
 * words only, so the face and the mark stay Sprout's own. A person's own
 * machine runs its own agent, which no persona names.
 */
import { createContext, useContext } from 'react';
import { SHARED_PLACE } from '../../../../hub/src/sprout/abilities.ts';
import { SPROUT_NAME, type SproutPersonas } from '../../../../hub/src/sprout/contract.ts';

/** The agent's name in a conversation on `host` that names `persona`, or none. */
export function agentName(list: SproutPersonas | undefined, at: { readonly host: string; readonly persona?: string | undefined }): string {
  if (at.host !== '' && at.host !== SHARED_PLACE) return SPROUT_NAME;
  // A persona no longer open to the person is not the one their next turn follows.
  const follows = at.persona && list?.personas.includes(at.persona) ? at.persona : list?.follows;
  return (follows && list?.called?.[follows]) || SPROUT_NAME;
}

/** The name in the conversation shown. */
export const AgentNameCtx = createContext(SPROUT_NAME);

export const useAgentName = (): string => useContext(AgentNameCtx);
