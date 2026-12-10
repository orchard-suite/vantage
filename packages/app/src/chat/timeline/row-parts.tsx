// upstream: t3code timeline.messages@04b3b6b2b9f200239a4b6a443add5031b71d4613
/** Parts more than one row draws: who said a message, for a screen reader, and when a row happened. */
import { cn } from '../ui/cn.ts';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from './timestamp-format.ts';

/** Names who said the message that follows, so a screen reader can move from message to message by heading. */
export function MessageAuthorHeading({ children }: { readonly children: string }) {
  return <h3 className="sr-only select-none">{children}</h3>;
}

/** When a message was said: the time, and the whole date in its tooltip. */
export function MessageTimestamp({ at }: { readonly at: string }) {
  return (
    <SharedTooltipTrigger render={<p className="m-0 text-muted text-s tabular-nums" />} label={formatChatTimestampTooltip(at)}>
      {formatDayAwareTimestamp(at)}
    </SharedTooltipTrigger>
  );
}

/** A row's time, shown while the pointer or the focus is on the row. Its row is a `group/timeline-row`. */
export function TimelineRowTimestamp({ at, className, alwaysVisible = false }: { readonly at: string; readonly className?: string; readonly alwaysVisible?: boolean }) {
  return (
    <SharedTooltipTrigger
      holdPositionOnExit={!alwaysVisible}
      render={
        <span
          className={cn(
            'pointer-events-none absolute me-1 shrink-0 whitespace-nowrap rounded-s text-muted text-s tabular-nums opacity-0 group-hover/timeline-row:pointer-events-auto group-hover/timeline-row:static group-hover/timeline-row:opacity-100 group-focus-within/timeline-row:pointer-events-auto group-focus-within/timeline-row:static group-focus-within/timeline-row:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:static pointer-coarse:opacity-100',
            alwaysVisible && 'pointer-events-auto static opacity-100',
            className,
          )}
        />
      }
      label={formatChatTimestampTooltip(at)}
    >
      {formatDayAwareTimestamp(at)}
    </SharedTooltipTrigger>
  );
}
