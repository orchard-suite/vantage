/** What the chat asks of the hub about a conversation: start one, send on it with its files, read them back, fork it, save a secret it asked for, rename it, delete it. */
import { attachmentPath, forkPath, SPROUT_API, type ConversationSummary, type Send, type SproutAttachment } from '../../../../hub/src/sprout/contract.ts';
import { send, sendForm } from '../../lib/api.ts';

const at = (id: string): string => `${SPROUT_API}/${encodeURIComponent(id)}`;

export const startConversation = (model?: string): Promise<ConversationSummary> => send<ConversationSummary>('POST', SPROUT_API, model ? { model } : {});

/** Sends on a conversation; a message answers with the id it waits under. */
export const sendOn = (id: string, what: Send): Promise<{ readonly id?: string }> => send<{ readonly id?: string }>('POST', `${at(id)}/send`, what);

/** Forks a conversation after one of its turns: the hub answers the copy, which goes on from there on its own. */
export const forkConversation = (id: string, turn: string): Promise<ConversationSummary> => send<ConversationSummary>('POST', forkPath(id), { turn });

/** A file a message sent, read back from the hub as the file it was. */
export async function readAttachment(id: string, attachment: SproutAttachment): Promise<File> {
  const answer = await fetch(attachmentPath(id, attachment.id));
  if (!answer.ok) throw new Error(`${attachment.name} could not be read back (${answer.status}).`);
  return new File([await answer.blob()], attachment.name, { type: attachment.mimeType });
}

/** Keeps a file on a conversation; the hub answers what a message names it by. */
export function attachFile(id: string, file: File): Promise<SproutAttachment> {
  const form = new FormData();
  form.set('file', file);
  return sendForm<SproutAttachment>(`${at(id)}/attachments`, form);
}

/** Saves the secret Sprout waits on, typed into its card: the value goes to the hub's sealed store, never into the conversation. */
export const saveSecret = (id: string, ask: string, value: string): Promise<unknown> => send('POST', `${at(id)}/secret`, { ask, value });

export const renameConversation = (id: string, title: string): Promise<ConversationSummary> => send<ConversationSummary>('PATCH', at(id), { title });

export const deleteConversation = (id: string): Promise<unknown> => send('DELETE', at(id));
