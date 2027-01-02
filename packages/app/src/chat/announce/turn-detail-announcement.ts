// upstream: t3code timeline.announce@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * What a screen reader can be told about the latest turn beyond its status:
 * the messages Sprout wrote on the way, and the step it is on.
 */
import { SPROUT_NAME } from '../../../../hub/src/sprout/contract.ts';
import type { ChatAloud } from '../../../../hub/src/sprout/chat-view.ts';
import type { Conversation } from '../state/conversation.ts';
import type { WorkLogEntry } from '../work-log/entry.ts';
import { workEntryOf } from '../work-log/entry.ts';
import { liveWorkEntryLabel } from '../work-log/presentation.ts';
import { markdownPlainText } from './markdown-plain-text.ts';

export interface TurnMessage {
  readonly id: string;
  /** Markdown. */
  readonly text: string;
  /** Sprout stopped writing it and went on working. A turn's closing reply never is. */
  readonly finished: boolean;
  /** It arrived after the entry the caller last saw, unlike history loaded above it. */
  readonly fresh: boolean;
}

export interface TurnDetail {
  /** The step Sprout is on, or null when its newest output is not a step. */
  readonly activity: string | null;
  /** Sprout's messages in the latest turn, oldest first. */
  readonly messages: ReadonlyArray<TurnMessage>;
  /** The conversation's newest entry. */
  readonly tailId: string | null;
}

export const NO_TURN_DETAIL: TurnDetail = { activity: null, messages: [], tailId: null };

const ACTIVITY_MAX_LENGTH = 120;
// Parsing is synchronous, and nobody listens to a longer message through a live region.
const MESSAGE_MAX_LENGTH = 2_000;
const announcementGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Up to `maxLength` code points of `text` without splitting a grapheme, or null when it fits. */
function cutText(text: string, maxLength: number): string | null {
  if (text.length <= maxLength) return null;
  let length = 0;
  for (const { segment, index } of announcementGraphemes.segment(text)) {
    length += [...segment].length;
    if (length > maxLength) return text.slice(0, index);
  }
  return null;
}

function stepLabel(work: WorkLogEntry): string | null {
  // Reasoning text is never read out.
  if (work.itemType === 'reasoning') return 'Thinking';
  if (work.status === 'failed' || work.status === 'stopped') return null;
  const label = liveWorkEntryLabel(work, true).replace(/\s+/g, ' ').trim();
  if (label === '') return null;
  const cut = cutText(label, ACTIVITY_MAX_LENGTH);
  return cut === null ? label : `${cut.trimEnd()}…`;
}

/** Reads the latest turn of a conversation, back to the message that started it. */
export function turnDetail(conversation: Pick<Conversation, 'entries' | 'turns'>, knownTailId: string | null): TurnDetail {
  const { entries } = conversation;
  const newestTurn = conversation.turns[conversation.turns.length - 1];
  const openTurn = newestTurn && !newestTurn.ended ? newestTurn.id : undefined;
  const last = entries.findLast((entry) => entry.kind !== 'news');
  const messages: TurnMessage[] = [];
  // Turns Sprout kept working in after the entry being looked at.
  const continuedTurns = new Set<string>();
  let activity: string | null | undefined;
  let fresh = true;
  let index = entries.length - 1;
  for (; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.kind === 'message' || entry.kind === 'about' || entry.kind === 'forked' || entry.kind === 'switched') break;
    if (entry.id === knownTailId) fresh = false;
    if (entry.kind === 'compacted' || entry.kind === 'moved' || entry.kind === 'persona') {
      // A compaction, or a move to another copy of the engine, is over by the time the conversation shows it.
      activity ??= null;
      continue;
    }
    if (entry.kind === 'ask' || entry.kind === 'act') {
      // A question, or an act that waits for the person's Send, is spoken as the conversation's status; once answered, the step it was for goes on.
      continuedTurns.add(entry.turn);
      continue;
    }
    // What Sprout changed on a card, work it offers, and a form it opened, is said in its reply; a note from an admin, and a line of what shipped, is no step of a turn.
    if (entry.kind === 'tuned' || entry.kind === 'offer' || entry.kind === 'form' || entry.kind === 'note' || entry.kind === 'news') continue;
    if (entry.kind === 'thinking' || entry.kind === 'tool') {
      continuedTurns.add(entry.turn);
      if (activity === undefined) activity = stepLabel(workEntryOf(entry, entry.turn === openTurn, entry === last));
      continue;
    }
    // A reply is newer than any step before it.
    activity ??= null;
    const streaming = entry.turn === openTurn && entry === last;
    messages.push({ id: entry.id, text: entry.text, finished: !streaming && continuedTurns.has(entry.turn), fresh });
    continuedTurns.add(entry.turn);
  }
  // Nothing is known to be new when the entry last seen is gone, or there was none.
  let tailKnown = !fresh;
  if (knownTailId !== null) {
    for (; !tailKnown && index >= 0; index -= 1) tailKnown = entries[index]!.id === knownTailId;
  }
  return {
    activity: activity ?? null,
    messages: (tailKnown ? messages : messages.map((message) => ({ ...message, fresh: false }))).reverse(),
    tailId: last?.id ?? null,
  };
}

export interface TurnDetailSnapshot extends TurnDetail {
  readonly level: ChatAloud;
  readonly status: 'working' | 'approval' | 'input' | 'idle';
}

export interface TurnDetailMemory {
  readonly activity: string | null;
  /** Each message seen in the turn, and whether it was already finished then. */
  readonly messages: ReadonlyMap<string, boolean>;
  readonly tailId: string | null;
}

/** The heading every one of Sprout's messages has in the conversation. */
export const MESSAGE_AUTHOR = SPROUT_NAME;

/**
 * Decides which of the turn's messages and steps a screen reader hears next.
 * The first snapshot of a thread is a silent baseline, like its status.
 */
export function nextTurnDetailAnnouncement(
  previous: TurnDetailMemory | null,
  next: TurnDetailSnapshot,
  author: string = MESSAGE_AUTHOR,
): {
  readonly memory: TurnDetailMemory;
  readonly messages: ReadonlyArray<string>;
  readonly activity: string | null;
} {
  const memory: TurnDetailMemory = {
    // A step is spoken again after a pause for an approval or a question.
    activity: next.status === 'working' ? next.activity : null,
    messages: new Map(next.messages.map((message) => [message.id, message.finished])),
    tailId: next.tailId,
  };
  // A turn that already ended is history, however late its entries arrive.
  if (previous === null || next.level === 'status' || next.status === 'idle') {
    return { memory, messages: [], activity: null };
  }
  return {
    memory,
    messages: next.messages
      .filter((message) => message.finished && previous.messages.get(message.id) !== true && (message.fresh || previous.messages.has(message.id)))
      .map((message) => {
        const cut = cutText(message.text, MESSAGE_MAX_LENGTH);
        return cut === null ? markdownPlainText(message.text) : `${markdownPlainText(cut)} More in the conversation.`;
      })
      .filter((text) => text !== '')
      .map((text) => `${author}: ${text}`),
    activity: next.level === 'everything' && memory.activity !== previous.activity ? memory.activity : null,
  };
}
