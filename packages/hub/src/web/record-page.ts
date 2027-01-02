/**
 * The parts of a record's page that the hub keeps beside the record
 * (VAN-3022): its history, the roadmap items it leaves owed, and its notes (comment-notes.ts). record-view.ts shapes the
 * record itself and places these.
 */
import type { RecordItem } from '../decisions/items.ts';
import type { RevisionRow } from '../decisions/repo.ts';
import type { Shaken } from '../tracking/shaken.ts';
import type { RulingWork } from '../tracking/ruling-work.ts';
import { calendarDay, clockOf, dayOf } from '../day.ts';
import type { NotesModel } from './notes-model.ts';
import { userWho, type Who } from '../auth/address.ts';

/** Everything the record's page shows beyond the record. */
export interface RecordAround {
  readonly revisions: readonly RevisionRow[];
  readonly items: readonly RecordItem[];
  /** Its notes, as the section at its end draws them. */
  readonly notes: NotesModel;
  /** Whom a name on the record is, so each leads to their page (VAN-5102). */
  readonly who: (raw: string) => Who;
  /** The approved work that goes stale if the proposed record is accepted (VAN-3111), and how many more the reader cannot open. */
  readonly shaken?: { readonly items: readonly Shaken[]; readonly hidden: number } | undefined;
  /** What accepting the revision that waits on the record does to each open item under it (VAN-0025). */
  readonly work?: RulingWork | undefined;
}

/** One revision: when, who, what it said, and where it was made. */
export interface HistoryLine {
  readonly id: string;
  readonly at: string;
  readonly when: string;
  readonly day: string;
  readonly who: Who;
  readonly what: string;
  readonly surface: string;
}

/** The revisions, newest first. */
export const historyLines = (revisions: readonly RevisionRow[]): HistoryLine[] =>
  revisions.map((v) => ({ id: v.id, at: v.created_at.toISOString(), when: clockOf(v.created_at), day: calendarDay(dayOf(v.created_at)), who: userWho(v.author_user_id, v.author_label ?? 'Someone'), what: v.message || 'saved', surface: v.surface }));
