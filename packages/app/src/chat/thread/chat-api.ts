/** What the chat asks of the hub about a conversation, and how a refusal reads. */
import type { ConversationSummary, Send, SproutAttachment, SproutPlace } from '../../../../hub/src/sprout/contract.ts';
import type { OfferFacts } from '../../../../hub/src/sprout/offer-shape.ts';
import type { StartPicks } from '../../../../hub/src/sprout/abilities.ts';
import { attachFile, changeConversation, deleteConversation, forkConversation, offerFacts, readAttachment, renameConversation, saveSecret, sendOn, startConversation, startToday } from '../state/api.ts';
import type { FirstDay } from '../../../../hub/src/sprout/paths.ts';
import { readFirstDay } from './first-day.ts';
import type { RewindApi } from './use-timeline-rewind.ts';

/** What the chat asks of the hub about a conversation. */
export interface ChatApi extends RewindApi {
  /** Starts a conversation with every pick the new chat made, where it picked to run, kept in the space it named by slug, in one call. */
  start(picks?: StartPicks, place?: SproutPlace, about?: string, space?: string): Promise<ConversationSummary>;
  /** Finds or makes the person's conversation for today, for the new chat that stands for it, with its picks. */
  today?(picks?: StartPicks): Promise<ConversationSummary>;
  send(id: string, what: Send): Promise<{ readonly id?: string }>;
  /** Keeps a file on the conversation, for a message to name. */
  attach(id: string, file: File): Promise<SproutAttachment>;
  /** Saves the secret Sprout waits on into the hub's sealed store. */
  secret(id: string, ask: string, value: string): Promise<unknown>;
  rename(id: string, title: string): Promise<unknown>;
  /** Takes the conversation out of the list until a time. */
  snooze(id: string, until: string): Promise<unknown>;
  /** What a card that offers work says beside it, read now. */
  offerFacts(id: string): Promise<OfferFacts>;
  remove(id: string): Promise<unknown>;
  /** What the organization says on a person's first day. */
  firstDay?(): Promise<FirstDay>;
}

/** The hub's own answers. */
export const hubApi: ChatApi = { start: startConversation, today: startToday, send: sendOn, attach: attachFile, file: readAttachment, fork: forkConversation, secret: saveSecret, rename: renameConversation, snooze: (id, until) => changeConversation(id, { snoozedUntil: until }), offerFacts, remove: deleteConversation, firstDay: readFirstDay };

export const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Something went wrong.');
