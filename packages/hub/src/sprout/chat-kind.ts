/**
 * What a conversation is for, and the emoji that says so (VAN-5087): the
 * person's list on the hub and the agent app on their own machine show the
 * same one, so a chat looks alike in both.
 */

/** The day, building an item, shaping one, reading a plan again, or whatever its person asks. One an agent works by itself, and that puts itself away, has the agent's emoji. */
export type ChatKind = 'chief' | 'build' | 'shape' | 'check' | 'sprout';

export const chatKind = (c: { readonly day?: string | null | undefined; readonly works?: string | null | undefined }): ChatKind => (c.day ? 'chief' : c.works === 'start' ? 'build' : c.works === 'step' ? 'shape' : c.works === 'refresh' ? 'check' : 'sprout');

export const KIND_EMOJI: Readonly<Record<ChatKind, string>> = { chief: '💼', build: '🤖', shape: '💭', check: '🤖', sprout: '🌱' };
