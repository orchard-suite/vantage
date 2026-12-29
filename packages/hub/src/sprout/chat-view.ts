/**
 * How much of a conversation the chat draws, as each person chooses it
 * (prefs/model.ts). The steps Sprout takes on the way to an answer: all of
 * them, the ones that failed, none, or none and only the answers, as T3
 * Code offers. And what a finished turn folds behind its time row: the
 * steps and the short notes between them, the steps alone, or nothing.
 * A question, a held act, what Sprout made, and a failure always show.
 * And how much of a turn a screen reader hears as Sprout works.
 */

/** Which steps the chat draws: all, all but those that worked, none, or only the answers. */
export const CHAT_TOOLS = ['showAll', 'hideSuccessful', 'hideAll', 'zen'] as const;
export type ChatTools = (typeof CHAT_TOOLS)[number];

/** What a finished turn folds: its steps and its progress notes, its steps alone, or nothing. */
export const CHAT_FOLDS = ['notes', 'steps', 'off'] as const;
export type ChatFold = (typeof CHAT_FOLDS)[number];

/** What a screen reader hears of a turn: how it stands, the messages Sprout finishes on the way too, or those and every step. */
export const CHAT_ALOUD = ['status', 'messages', 'everything'] as const;
export type ChatAloud = (typeof CHAT_ALOUD)[number];

export interface ChatView {
  readonly tools: ChatTools;
  readonly fold: ChatFold;
}

export const DEFAULT_CHAT_VIEW: ChatView = { tools: 'showAll', fold: 'notes' };

/** What each choice is called where a person picks it. */
export const CHAT_TOOLS_WORDS: Readonly<Record<ChatTools, string>> = { showAll: 'Show all', hideSuccessful: 'Hide successful', hideAll: 'Hide all', zen: 'Answers only' };
export const CHAT_FOLDS_WORDS: Readonly<Record<ChatFold, string>> = { notes: 'Steps and notes', steps: 'Steps only', off: 'Nothing' };
export const CHAT_ALOUD_WORDS: Readonly<Record<ChatAloud, string>> = { status: 'Status only', messages: 'Status and messages', everything: 'Status, messages, and steps' };
