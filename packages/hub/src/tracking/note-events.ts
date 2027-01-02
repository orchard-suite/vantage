/**
 * The events that talk on an item, and what each does to its count of notes
 * (VAN-3006, VAN-5017). A note is named by its event's position. A note may
 * answer another note or a question (`re`), take the place of an earlier
 * note (`replaces`), and name people (`names`), whom it waits on until they
 * answer or someone settles it. A thread, a note or a question with what
 * answers it, is settled by saying what came of it, and opened again.
 */
import type { Said } from './import-shape.ts';
import type { Audience, NoteFile } from './audience.ts';

/** The most a line that says what came of a thread holds. */
export const OUTCOME_MAX = 300;

/** One mail of a note, by its id, and the address it goes to. */
export interface SentTo {
  readonly mail: string;
  readonly to: string;
}

/** A help page an answer rests on: its address and title, and the words of it that answer. The public log leaves the quote out. */
export interface AnswerPage {
  readonly page: string;
  readonly title: string;
  readonly quote?: string;
}

export type NoteEvent =
  /** `from` is where the note came from, a link: a journal day, a page, another tool (VAN-3085). `to` addresses it to a run: the one working, or `next` for the next round (VAN-3065). */
  | {
      readonly type: 'noted';
      readonly text: string;
      readonly said?: Said;
      readonly from?: string;
      readonly to?: string;
      /** On an agent's note: the item's people, or whoever works it next. An agent's note that says neither is for the next worker. */
      readonly reader?: 'person' | 'agent';
      /** Which readers see it; the team when absent, as on every note from before VAN-3155. */
      readonly audience?: Audience;
      /** A reply to whoever asked that waits for a person's Send (VAN-3163 point 4): a note for the team until then. */
      readonly draft?: true;
      readonly files?: readonly NoteFile[];
      /** It is a draft Vantage wrote because whoever asked did not answer (VAN-3163 point 5): which one it is, from 1. */
      readonly follow?: number;
      /** Vantage answered the request with it, from these help pages and nothing else (VAN-3155 point 6): public, or a draft until a person sends it, and at most one on a request. */
      readonly answer?: readonly AnswerPage[];
      /** The note or question it answers, by its event's position: always the one that began the thread. */
      readonly re?: number;
      /** The earlier note whose place it takes: that one leaves the notes, and the history keeps it. */
      readonly replaces?: number;
      /** The people it names, by id, as its words resolved when it was written. */
      readonly names?: readonly string[];
      /** Someone on the request's mail thread said it there, who neither asked for it nor reads it (VAN-3155 point 15). */
      readonly mailed?: true;
      /** The people outside the request it was sent to by mail (VAN-3155 point 10): always a note for the team. */
      readonly sent?: readonly SentTo[];
      /** The address it came back from, on an answer to a note that was sent out: always a note for the team. */
      readonly outside?: string;
    }
  /** A note's words changed by its author, the item's owner, or a workspace owner (VAN-3006): `note` is the position of the note's event, `was` what it said before. */
  | { readonly type: 'note-edited'; readonly note: number; readonly text: string; readonly was: string; readonly names?: readonly string[]; /** The files the note names now, when the edit changed them. */ readonly files?: readonly NoteFile[] }
  /** A note taken back by the same people: it leaves the notes and every count, and its events stay. */
  | { readonly type: 'note-retracted'; readonly note: number; readonly reason?: string }
  /** What came of a thread, in one line: it waits on nobody from then on. */
  | { readonly type: 'note-settled'; readonly note: number; readonly outcome: string }
  /** A settled thread is open again. */
  | { readonly type: 'note-reopened'; readonly note: number };

/** The item's count of notes after one of these events. */
export function notesAfter(notes: number, d: NoteEvent): number {
  if (d.type === 'noted') return notes + (d.replaces === undefined ? 1 : 0);
  return d.type === 'note-retracted' ? Math.max(0, notes - 1) : notes;
}

/** The place of a note on its item's page, which a link to it opens. */
export const noteAnchor = (id: number): string => `note-${id}`;
