// upstream: t3code timeline.messages@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * The rows that stand for a state and not for something said: a turn at
 * work, Sprout thinking with nothing else to show for it, and a turn that
 * failed.
 */
import { useMemo } from 'react';
import { tickTextContent } from '../lib/tick-text.ts';
import type { TimelineRowOf } from './rows.ts';
import { formatWorkingTimer } from './timestamp-format.ts';

/** How long the turn has run, counted by the second without drawing the row again. */
function WorkingTimer({ since }: { readonly since: string }) {
  const ref = useMemo(() => tickTextContent((nowMs) => formatWorkingTimer(since, nowMs), true), [since]);
  // A clock that counts is not news: a screen reader does not read each second.
  return <span ref={ref} aria-live="off" />;
}

/** The head of the turn at work, where its fold will be once it ends. */
export function WorkingRow({ row }: { readonly row: TimelineRowOf<'working'> }) {
  return (
    <div className="border-line border-b pb-2 pt-1">
      <div className="flex h-6 min-w-0 items-baseline gap-2 px-1 text-m text-muted leading-relaxed tabular-nums">
        <span className="relative shrink-0 overflow-hidden whitespace-nowrap">
          {row.since === null ? (
            'Working...'
          ) : (
            <>
              Working for <WorkingTimer since={row.since} />
            </>
          )}
        </span>
      </div>
    </div>
  );
}

export function ThinkingRow() {
  return (
    <div className="px-1 text-m text-muted leading-relaxed" data-live-activity="true">
      Thinking
    </div>
  );
}

export function FailureRow({ row }: { readonly row: TimelineRowOf<'failure'> }) {
  return (
    <div className="rounded-m border border-bad-line bg-bad-bg px-3 py-2 text-bad-ink text-s" role="alert">
      {row.text}
    </div>
  );
}
