/**
 * The parts of a record's page that the hub keeps beside the record
 * (VAN-3022): who accepted it, its history, the roadmap items it leaves
 * owed, and its comments with their replies. record-view.ts shapes the
 * record itself and places these.
 */
import type { CommentRow } from '../comments.ts';
import { renderMentions } from '../mentions.ts';
import type { RecordItem } from '../decisions/items.ts';
import type { RevisionRow } from '../decisions/repo.ts';
import type { Shaken } from '../tracking/shaken.ts';
import type { RulingWork } from '../tracking/ruling-work.ts';
import type { Acceptance } from '../decisions/types.ts';
import { clockOf } from '../day.ts';
import { userWho, type Who } from '../auth/address.ts';

/** Everything the record's page shows beyond the record. */
export interface RecordAround {
  readonly revisions: readonly RevisionRow[];
  readonly items: readonly RecordItem[];
  readonly comments: readonly CommentRow[];
  /** Names for authors and mentioned people, by user id. */
  readonly labels: ReadonlyMap<string, string>;
  /** Whom a name on the record is, so each leads to their page (VAN-5102). */
  readonly who: (raw: string) => Who;
  /** The comments route of the record, which the forms post to. */
  readonly api: string;
  /** The approved work that goes stale if the proposed record is accepted (VAN-3111), and how many more the reader cannot open. */
  readonly shaken?: { readonly items: readonly Shaken[]; readonly hidden: number } | undefined;
  /** What accepting the revision that waits on the record does to each open item under it (VAN-0025). */
  readonly work?: RulingWork | undefined;
}

/** Accepted by whom and when, for the record's meta row. */
export function acceptedText(a: Acceptance): string {
  return `${a.by ?? 'A person no longer on the hub'}${a.via ? ` through ${a.via}` : ''}, ${clockOf(a.at)}`;
}

/** One revision: when, who, what it said, and where it was made. */
export interface HistoryLine {
  readonly at: string;
  readonly when: string;
  readonly who: Who;
  readonly what: string;
  readonly surface: string;
}

/** The revisions, newest first. */
export const historyLines = (revisions: readonly RevisionRow[]): HistoryLine[] =>
  revisions.map((v) => ({ at: v.created_at.toISOString(), when: clockOf(v.created_at), who: userWho(v.author_user_id, v.author_label ?? 'Someone'), what: v.message || 'saved', surface: v.surface }));

/** One comment: who said it, when, and its words with each mention as a name. */
export interface CommentLine {
  readonly id: string;
  readonly who: string;
  readonly at: string;
  readonly when: string;
  readonly resolved: boolean;
  readonly text: string;
}

/** A thread: its first comment, its replies, and where Resolve posts while it is open. */
export interface CommentThread {
  readonly root: CommentLine;
  readonly replies: readonly CommentLine[];
  readonly resolve?: string;
}

export interface CommentsView {
  /** Where a new comment and a reply post. */
  readonly api: string;
  readonly threads: readonly CommentThread[];
}

function line(c: CommentRow, labels: ReadonlyMap<string, string>): CommentLine {
  return { id: c.id, who: c.author_user_id ? (labels.get(c.author_user_id) ?? 'Someone') : 'Someone', at: c.created_at.toISOString(), when: clockOf(c.created_at), resolved: !!c.resolved_at, text: renderMentions(c.text, labels) };
}

/** Each thread, oldest first, its replies under it. */
export function commentsView(around: Pick<RecordAround, 'comments' | 'labels' | 'api'>): CommentsView {
  const threads = around.comments
    .filter((c) => !c.reply_to)
    .map((root) => ({
      root: line(root, around.labels),
      replies: around.comments.filter((c) => c.reply_to === root.id).map((c) => line(c, around.labels)),
      ...(root.resolved_at ? {} : { resolve: `${around.api}/${encodeURIComponent(root.id)}/resolve` }),
    }));
  return { api: around.api, threads };
}
