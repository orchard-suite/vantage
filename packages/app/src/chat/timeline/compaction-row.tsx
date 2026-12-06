// upstream: t3code timeline.compaction@67bcb9f534a8b47e70216b15a085c615296f94b3
/** A rule across the conversation where its context was compacted, with how much room that made. */
import { ShrinkIcon } from '../ui/icons.tsx';
import type { TimelineRowOf } from './rows.ts';

export function ContextCompactionRow({ row }: { readonly row: TimelineRowOf<'context-compaction'> }) {
  return (
    <div role="separator" aria-label={row.label} className="mx-auto flex w-full max-w-(--chat-content-max-width) items-center gap-3 py-1 text-muted text-s">
      <span className="h-px flex-1 bg-line" />
      <span className="flex min-w-0 items-center gap-1.5 tabular-nums">
        <ShrinkIcon className="size-3 shrink-0" />
        {row.label}
      </span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
