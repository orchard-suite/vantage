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
  /** What it was answered, and when. */
  readonly answer?: string;
  readonly at?: string;
  /** The reader answered it. */
  readonly mine?: true;
}

/** Whether it is a move of the person's with no question on it. */
export const isMove = (q: Pick<AskedQuestion, 'id'>): boolean => q.id.startsWith('move:');

/** What a move of the person's is known by: the wake that named it, and its item. */
export const moveId = (place: string, key: string): string => `move:${place}:${key}`;
