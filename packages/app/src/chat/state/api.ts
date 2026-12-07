/** What the chat asks of the hub about a conversation: start one, send on it, save a secret it asked for, rename it, delete it. */
import { SPROUT_API, type ConversationSummary, type Send } from '../../../../hub/src/sprout/contract.ts';
import { send } from '../../lib/api.ts';

const at = (id: string): string => `${SPROUT_API}/${encodeURIComponent(id)}`;

export const startConversation = (model?: string): Promise<ConversationSummary> => send<ConversationSummary>('POST', SPROUT_API, model ? { model } : {});

/** Sends on a conversation; a message answers with the id it waits under. */
export const sendOn = (id: string, what: Send): Promise<{ readonly id?: string }> => send<{ readonly id?: string }>('POST', `${at(id)}/send`, what);

/** Saves the secret Sprout waits on, typed into its card: the value goes to the hub's sealed store, never into the conversation. */
export const saveSecret = (id: string, ask: string, value: string): Promise<unknown> => send('POST', `${at(id)}/secret`, { ask, value });

export const renameConversation = (id: string, title: string): Promise<ConversationSummary> => send<ConversationSummary>('PATCH', at(id), { title });

export const deleteConversation = (id: string): Promise<unknown> => send('DELETE', at(id));
