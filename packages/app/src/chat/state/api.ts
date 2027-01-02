/** What the chat asks of the hub about a conversation: list them, find them, start one, send on it with its files, read them back, fork it, save a secret it asked for, change its title or its place in the list, delete it. */
import { attachmentPath, forkPath, SPROUT_API, SPROUT_SEARCH_API, type ConversationChange, type ConversationMatch, type ConversationSummary, type Send, type SproutAttachment, type SproutPlace } from '../../../../hub/src/sprout/contract.ts';
import type { FormNow } from '../../../../hub/src/sprout/form-shape.ts';
import type { OfferFacts } from '../../../../hub/src/sprout/offer-shape.ts';
import type { StartPicks } from '../../../../hub/src/sprout/abilities.ts';
import { get, send, sendForm } from '../../lib/api.ts';
import { hubFetch } from '../../lib/door.ts';

const at = (id: string): string => `${SPROUT_API}/${encodeURIComponent(id)}`;

/** Starts a conversation where `place` says, else where the hub puts a new one, with the person's picks, in one call: the hub keeps those its place takes. With `about`, the person's one conversation on the thing at that address, made or found. With `space`, it is kept in that one, by its slug. */
export const startConversation = (picks: StartPicks = {}, place?: SproutPlace, about?: string, space?: string): Promise<ConversationSummary> =>
  send<ConversationSummary>('POST', SPROUT_API, { ...(place?.host ? { host: place.host, ...(place.template ? { template: place.template } : {}) } : {}), ...(about !== undefined ? { about: { thing: about } } : {}), ...(space !== undefined ? { space } : {}), ...picks });

/** The person's conversation for today, made by their first message of the day, with their device's zone for a person whose day follows it, and its picks. */
export const startToday = (picks: StartPicks = {}): Promise<ConversationSummary> => send<ConversationSummary>('POST', SPROUT_API, { today: true, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...picks });

/** Sends on a conversation; a message answers with the id it waits under. */
export const sendOn = (id: string, what: Send): Promise<{ readonly id?: string }> => send<{ readonly id?: string }>('POST', `${at(id)}/send`, what);

/** Forks a conversation after one of its turns: the hub answers the copy, which goes on from there on its own. */
export const forkConversation = (id: string, turn: string, side = false): Promise<ConversationSummary> => send<ConversationSummary>('POST', forkPath(id), side ? { turn, side } : { turn });

/** A file a message sent, read back from the hub as the file it was. */
export async function readAttachment(id: string, attachment: SproutAttachment): Promise<File> {
  const answer = await hubFetch(attachmentPath(id, attachment.id));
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

/** What a card that offers work says beside it now: what would hold a start, and where the work may be kept. */
export const offerFacts = (id: string): Promise<OfferFacts> => get<OfferFacts>(`${at(id)}/offer`);

/** A form in the chat as its person left it. */
export const formNow = (id: string, form: string): Promise<FormNow> => get<FormNow>(`${at(id)}/forms/${encodeURIComponent(form)}`);

export const renameConversation = (id: string, title: string): Promise<ConversationSummary> => send<ConversationSummary>('PATCH', at(id), { title });

/** Changes a conversation's title or its place in the list: pinned, settled, snoozed, seen. */
export const changeConversation = (id: string, change: ConversationChange): Promise<ConversationSummary> => send<ConversationSummary>('PATCH', at(id), change);

export interface ConversationList {
  readonly configured: boolean;
  readonly conversations: readonly ConversationSummary[];
}

/** The person's conversations, newest first. */
export const listConversations = (signal?: AbortSignal): Promise<ConversationList> => get<ConversationList>(SPROUT_API, signal);

/** The conversations whose messages hold the words, each with the line that does. */
export const searchConversations = (q: string, signal?: AbortSignal): Promise<{ readonly matches: readonly ConversationMatch[] }> => get(`${SPROUT_SEARCH_API}?q=${encodeURIComponent(q)}`, signal);

export const deleteConversation = (id: string): Promise<unknown> => send('DELETE', at(id));
