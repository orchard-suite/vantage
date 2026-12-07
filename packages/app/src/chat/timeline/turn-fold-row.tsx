// upstream: t3code timeline.folds@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * The row a finished turn folds behind: how long it took, and a press
 * that shows or hides what led to its answer.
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
          className="flex cursor-pointer select-none items-center gap-1 rounded-s border-0 bg-transparent px-1 py-0 font-sans text-m text-muted leading-relaxed tabular-nums transition-colors hover:text-ink"
        >
          <span>{row.label}</span>
          {row.expanded ? <ChevronDownIcon className="size-3.5" /> : <ChevronRightIcon className="size-3.5" />}
        </button>
        <TimelineRowTimestamp at={row.at} className="ms-auto" />
      </div>
    </div>
  );
}
