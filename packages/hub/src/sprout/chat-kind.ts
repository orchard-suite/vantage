/**
 * What a conversation is for, and the emoji that says so (VAN-5087): the
 * person's list on the hub and the agent app on their own machine show the
 * same one, so a chat looks alike in both.
 */

/** The day, building an item, shaping one, or whatever its person asks. */
export type ChatKind = 'chief' | 'build' | 'shape' | 'sprout';

export const chatKind = (c: { readonly day?: string | null | undefined; readonly works?: string | null | undefined }): ChatKind => (c.day ? 'chief' : c.works === 'start' ? 'build' : c.works === 'step' ? 'shape' : 'sprout');

export const KIND_EMOJI: Readonly<Record<ChatKind, string>> = { chief: '💼', build: '🤖', shape: '💭', sprout: '🌱' };
