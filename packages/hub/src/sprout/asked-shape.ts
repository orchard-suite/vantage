/** One question a conversation put before its person, as it stands now (asked.ts), in the shape the app and the server share. */
import type { AskCard } from '../tracking/questions.ts';

export interface AskedQuestion {
  /** The question's own id, `record:<key>` for a record's, or `moveId` for a move of the person's that a wake named with no question. */
  readonly id: string;
  /** The item or record it is on, and its title. */
  readonly key: string;
  readonly title: string;
  /** The question in the line that asks it. */
  readonly text: string;
  /** It is a step the person does, not a question they answer. */
  readonly step?: true;
  /** Each place the conversation asked it, first to last: a wake's message, or an answer's turn. The chat draws it at the first alone. */
  readonly places: readonly string[];
  /** Still open, answered, or gone: taken back, dropped with its item, or a move that is no longer the person's. */
  readonly state: 'open' | 'answered' | 'gone';
  /** Its card, while it is open and the reader may answer it. */
  readonly card?: AskCard;
  /** What the reader may snooze its item with, while its card is here: its space's choices (VAN-3141). None on a record's question. */
  readonly snooze?: readonly string[];
  /** The reader snoozed its item: when it comes back, as an ISO instant. */
  readonly snoozed?: string;
  /** What it was answered, and when. */
  readonly answer?: string;
  readonly at?: string;
  /** The reader answered it. */
  readonly mine?: true;
}

/** An item the chat says shipped, as it stands now (shipped.ts). */
export interface ShippedFacts {
  /** Its page. */
  readonly url: string;
  /** Whether its change is live, in a few words; none for one no commit is known of. */
  readonly live?: string;
}

/** What a chat reads of the things its lines name (chat-reads.ts). */
export interface AskedAnswer {
  readonly questions: readonly AskedQuestion[];
  readonly shipped: Readonly<Record<string, ShippedFacts>>;
}

/** Whether it is a move of the person's with no question on it. */
export const isMove = (q: Pick<AskedQuestion, 'id'>): boolean => q.id.startsWith('move:');

/** What a move of the person's is known by: the wake that named it, and its item. */
export const moveId = (place: string, key: string): string => `move:${place}:${key}`;
