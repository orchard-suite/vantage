/**
 * The updates between two messages as one line (VAN-5041 point 15): it
 * counts them by kind, and a press shows each. A lone update keeps its own
 * line. A question that waits on the person, or that they snoozed, is never
 * counted away: its line stays in sight. The fold sits where its newest
 * update was, and keeps its place in the page's memory as more arrive.
 */
import type { CheckedInRow, UpdateRow } from './news-rows.ts';
import type { TimelineRow, TimelineRowOf } from './rows.ts';

/** The kinds a fold counts, in the order it says them: what went wrong is never the part a narrow line cuts. */
const KINDS = ['stopped', 'shipped', 'answered', 'settled', 'checked'] as const;
type UpdateKind = (typeof KINDS)[number];

export interface UpdatesRow {
  readonly kind: 'updates';
  readonly id: string;
  readonly at: string;
  readonly counts: readonly { readonly what: UpdateKind; readonly n: number }[];
  /** The newest one that says something, which the line names while it is new. */
  readonly newest?: NamedUpdate;
  readonly opens: string;
  readonly expanded: boolean;
  /** What its own lines open, so a way to one of them opens this first. */
  readonly folds: readonly string[];
}

/** An update as a line or a pill names it. */
export type NamedUpdate = Pick<UpdateRow, 'id' | 'tone' | 'word' | 'title'>;

type Folded = TimelineRow & (UpdateRow | CheckedInRow);

const isFolded = (row: TimelineRow): row is Folded => row.kind === 'checked-in' || (row.kind === 'update' && row.tone !== 'ask' && row.tone !== 'later');

function kindOf(row: Folded): UpdateKind {
  if (row.kind === 'checked-in') return 'checked';
  if (row.tone === 'ok') return 'shipped';
  if (row.tone === 'bad') return 'stopped';
  return row.word === 'You answered' || row.word === 'Answered' ? 'answered' : 'settled';
}

const named = ({ id, tone, word, title }: UpdateRow): NamedUpdate => ({ id, tone, word, title });

const placed = ({ last: _, ...row }: TimelineRow, last: TimelineRow['last']): TimelineRow => ({ ...row, ...(last ? { last } : {}) }) as TimelineRow;

/** One stretch of the talk, from the message `after` which it comes. */
function foldStretch(rows: readonly TimelineRow[], after: string, isOpen: (fold: string) => boolean): readonly TimelineRow[] {
  const lines = rows.filter(isFolded);
  const newestLine = lines.at(-1);
  if (lines.length < 2 || !newestLine) return rows;
  const inside: TimelineRow[] = [];
  const out: TimelineRow[] = [];
  let at = 0;
  let within = false;
  for (const row of rows) {
    // What a line opened goes where its line goes.
    within = isFolded(row) || (within && row.under === true);
    if (row === newestLine) at = out.length;
    (within ? inside : out).push(row);
  }
  const opens = `updates:${after}`;
  const expanded = isOpen(opens);
  const last = inside.at(-1)?.last;
  const newest = lines.findLast((r) => r.kind === 'update');
  const fold: TimelineRowOf<'updates'> = {
    kind: 'updates',
    id: opens,
    at: newestLine.at,
    counts: KINDS.flatMap((what) => {
      const n = lines.filter((r) => kindOf(r) === what).length;
      return n ? [{ what, n }] : [];
    }),
    ...(newest?.kind === 'update' ? { newest: named(newest) } : {}),
    opens,
    expanded,
    folds: lines.flatMap((r) => (r.opens ? [r.opens] : [])),
  };
  const shown = expanded ? [fold, ...inside.map((row, i) => placed(row, i === inside.length - 1 ? last : undefined))] : [placed(fold, last)];
  return [...out.slice(0, at), ...shown, ...out.slice(at)];
}

/** The rows with the updates of each stretch between two messages on one line. */
export function foldUpdates(rows: readonly TimelineRow[], isOpen: (fold: string) => boolean): TimelineRow[] {
  const out: TimelineRow[] = [];
  let stretch: TimelineRow[] = [];
  let after = 'start';
  for (const row of rows) {
    if (!row.under && (row.kind === 'message' || row.kind === 'chat-message')) {
      out.push(...foldStretch(stretch, after, isOpen), row);
      stretch = [];
      after = row.id;
    } else stretch.push(row);
  }
  return [...out, ...foldStretch(stretch, after, isOpen)];
}

/** The newest thing a wake said, and the row it is on. */
export function newsOf(rows: readonly TimelineRow[], wake: string): { readonly row: string; readonly update: NamedUpdate } | undefined {
  const own = `update:${wake}:`;
  for (const row of rows.toReversed()) {
    const update = row.kind === 'updates' ? row.newest : row.kind === 'update' ? row : undefined;
    if (update?.id.startsWith(own) && update.tone !== 'was') return { row: row.id, update: named(update as UpdateRow) };
  }
  return undefined;
}
