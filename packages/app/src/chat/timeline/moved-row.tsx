/** A rule across the conversation where the hub's engine was replaced under the turn, with what Sprout did about it. */
import { RefreshIcon } from '../ui/icons.tsx';
import type { TimelineRowOf } from './rows.ts';

export function TurnMovedRow({ row }: { readonly row: TimelineRowOf<'turn-moved'> }) {
  return (
    <div role="separator" aria-label={row.label} className="mx-auto flex w-full max-w-(--chat-content-max-width) items-center gap-3 py-1 text-muted text-s">
      <span className="h-px flex-1 bg-line" />
      <span className="flex min-w-0 items-center gap-1.5">
        <RefreshIcon className="size-3 shrink-0" />
        {row.label}
      </span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
