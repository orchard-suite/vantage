/**
 * Who Sprout acts as: the person, with Sprout named beside them as the
 * agent (VAN-2009), in one conversation. The conversation is its own run,
 * as a session on a laptop is, so what one conversation read never fences
 * another. A turn's tools and a held act the person sends both act as this.
 */
import { hubSession, type Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';

/** Who Sprout's calls name as the agent beside the person. */
export const SPROUT_AGENT = { id: 'sprout', label: 'Sprout' } as const;

/** Sprout as one person in one conversation; none for a person who is gone or switched off. */
export async function sproutPrincipal(db: Db, userId: string, conversationId: string): Promise<Principal | undefined> {
  const person = await personPrincipal(db, userId);
  return person ? { ...person, surface: 'mcp', agent: SPROUT_AGENT, conversation: conversationId, session: hubSession(SPROUT_AGENT.id, conversationId) } : undefined;
}
