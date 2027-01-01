// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The usage rows of the details card, from T3's details usage: the model's
 * usage limit as Claude Code last told it, and how much of the context the
 * last answer filled. Each row is a label, a hairline, and a value; its
 * tooltip says the rest. Sprout spends one credential, so there is one
 * limit and no account list, and the hub does not know the model's context
 * size, so the context row counts tokens with no bar.
 */
import type { ReactNode } from 'react';
import type { Conversation, EntryOf } from '../state/conversation.ts';
import { compactionLine } from '../timeline/compaction.ts';
import { cn } from '../ui/cn.ts';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { ThreadDetailsSection } from './details-parts.tsx';

const WINDOWS: Readonly<Record<string, string>> = { five_hour: '5-hour', seven_day: 'Weekly', seven_day_opus: 'Weekly Opus', seven_day_sonnet: 'Weekly Sonnet', overage: 'Extra usage' };

const resetTime = (iso: string): string => new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** Tokens as a person reads them: 950, 12.4k, 1.2M. */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

/** What the last finished answer held in its context: what it read, fresh and from the cache. */
export function contextTokens(c: Pick<Conversation, 'turns'> | undefined): number | null {
  const ended = c?.turns.findLast((t) => t.ended !== undefined)?.ended;
  if (!ended) return null;
  const t = ended.tokens;
  return t.input + t.cacheRead + t.cacheWrite;
}

export interface UsageLimitView {
  readonly label: string;
  /** Percent used, 0 to 100, or null when Claude Code gave no fraction. */
  readonly used: number | null;
  readonly value: string;
  readonly tone: 'error' | 'warning' | null;
  readonly details: readonly string[];
}

/** The limit's row, or none before Claude Code told any, or after its reset passed. */
export function usageLimitView(c: Pick<Conversation, 'limits'> | undefined, now: number): UsageLimitView | null {
  const l = c?.limits;
  if (!l) return null;
  if (l.resetsAt !== undefined && Date.parse(l.resetsAt) <= now) return null;
  const label = l.window ? (WINDOWS[l.window] ?? l.window.replaceAll('_', ' ')) : 'Usage';
  const used = l.used === undefined ? null : Math.round(Math.max(0, Math.min(1, l.used)) * 100);
  const value = l.status === 'rejected' ? 'Limit reached' : used !== null ? `${used}% used` : l.status === 'allowed' ? 'Under the limit' : 'Near the limit';
  const tone = l.status === 'rejected' ? 'error' : l.status === 'allowed' ? null : 'warning';
  return { label, used: l.status === 'rejected' ? 100 : used, value, tone, details: l.resetsAt ? [`Resets ${resetTime(l.resetsAt)}`] : [] };
}

/** One label, hairline, and value row; the row opens its tooltip. */
export function UsageRow({ label, fill, tone, value, tooltip }: { readonly label: string; readonly fill: number | null; readonly tone: 'error' | 'warning' | null; readonly value: string; readonly tooltip: ReactNode }) {
  return (
    <SharedTooltipTrigger
      side="left"
      label={tooltip}
      render={
        <div tabIndex={0} aria-label={`${label}: ${value}`} className="col-span-3 grid h-6 cursor-default grid-cols-subgrid items-center rounded-l px-2.5 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset">
          <span className="max-w-28 truncate text-muted">{label}</span>
          {fill !== null ? (
            <span className="relative h-0.75 rounded-pill bg-line">
              {fill > 0 ? <span className={cn('absolute inset-y-0 left-0 rounded-pill', tone === 'error' ? 'bg-bad-ink' : tone === 'warning' ? 'bg-warn-ink' : 'bg-muted')} style={{ width: `max(${fill}%, 6px)` }} /> : null}
            </span>
          ) : (
            <span />
          )}
          <span className={cn('whitespace-nowrap text-right tabular-nums', tone === 'error' ? 'text-bad-ink' : 'text-ink2')}>{value}</span>
        </div>
      }
    />
  );
}

export function ThreadDetailsUsage({ conversation, now }: { readonly conversation: Conversation | undefined; readonly now: number }) {
  const view = usageLimitView(conversation, now);
  return (
    <ThreadDetailsSection headingId="thread-details-usage-heading" title="Usage limits" showHeading={false} data-thread-details-compact-rows>
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
        {view === null ? (
          <p className="col-span-3 m-0 px-2.5 py-1 text-faint">No usage reported yet</p>
        ) : (
          <UsageRow
            label={view.label}
            fill={view.used}
            tone={view.tone}
            value={view.value}
            tooltip={
              <span className="flex flex-col">
                <span className="text-ink">{`${view.label} limit: ${view.value}`}</span>
                {view.details.map((d) => (
                  <span key={d} className="text-muted">
                    {d}
                  </span>
                ))}
              </span>
            }
          />
        )}
      </div>
    </ThreadDetailsSection>
  );
}

export function ThreadDetailsContext({ conversation }: { readonly conversation: Conversation | undefined }) {
  const used = contextTokens(conversation);
  // What the hub compacted while the conversation was quiet: the timeline leaves it out.
  const quiet = conversation?.entries.findLast((e): e is EntryOf<'compacted'> => e.kind === 'compacted' && e.quiet === true);
  if (used === null && !quiet) return null;
  const value = formatTokens(used ?? 0);
  const line = quiet && compactionLine(quiet);
  return (
    <ThreadDetailsSection headingId="thread-details-context-heading" title="Context window" showHeading={false} data-thread-details-compact-rows>
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
        {used === null ? null : <UsageRow label="Context" fill={null} tone={null} value={value} tooltip={<span className="text-ink">{`Context: ${used.toLocaleString()} tokens used by the last answer`}</span>} />}
        {line ? <UsageRow label="Compacted" fill={null} tone={null} value={line.tokens ? `${line.tokens.before} → ${line.tokens.after}` : 'While quiet'} tooltip={<span className="text-ink">{line.label}</span>} /> : null}
      </div>
    </ThreadDetailsSection>
  );
}
