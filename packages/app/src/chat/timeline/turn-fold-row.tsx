// upstream: t3code timeline.folds@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * The row a finished turn folds behind: how long it took, and a press
 * that shows or hides what led to its answer. An answer the hub lost, and
 * Sprout began again, folds the same way behind its own row.
 */
import { ChevronDownIcon, ChevronRightIcon } from '../ui/icons.tsx';
import { TimelineRowTimestamp } from './row-parts.tsx';
import type { TimelineRowOf } from './rows.ts';

export function TurnFoldRow({ row, onToggle }: { readonly row: TimelineRowOf<'turn-fold'>; readonly onToggle: (turn: string) => void }) {
  return (
    <div className="group/timeline-row border-line border-b pb-2 pe-0.5 pt-1">
      <div className="relative flex items-center gap-1">
        <button
          type="button"
          aria-expanded={row.expanded}
          data-scroll-anchor-ignore
          onClick={() => onToggle(row.turn)}
          className="flex min-h-6 cursor-pointer select-none items-center gap-1 rounded-s border-0 bg-transparent px-1 py-0 font-sans text-m text-muted leading-relaxed tabular-nums transition-colors hover:text-ink"
        >
          <span>{row.label}</span>
          {row.expanded ? <ChevronDownIcon className="size-3.5" /> : <ChevronRightIcon className="size-3.5" />}
        </button>
        <TimelineRowTimestamp at={row.at} className="ms-auto" />
      </div>
    </div>
  );
}

/** What Sprout did before the hub lost its engine, folded behind one press. */
export function AttemptFoldRow({ row, onToggle }: { readonly row: TimelineRowOf<'attempt-fold'>; readonly onToggle: (attempt: string) => void }) {
  return (
    <button
      type="button"
      aria-expanded={row.expanded}
      data-scroll-anchor-ignore
      data-superseded-attempt-id={row.attempt}
      onClick={() => onToggle(row.attempt)}
      className="flex w-full cursor-pointer select-none items-center gap-2 rounded-m border border-line bg-sunken px-2.5 py-2 text-left font-sans transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
    >
      {row.expanded ? <ChevronDownIcon className="size-3.5 shrink-0 text-muted" /> : <ChevronRightIcon className="size-3.5 shrink-0 text-muted" />}
      <span className="font-medium text-ink2 text-xs">{row.label}</span>
      <span className="text-muted text-xs">Cut off when the hub restarted</span>
    </button>
  );
}
