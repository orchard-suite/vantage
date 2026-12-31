// upstream: t3code timeline.events@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * The facts of a conversation's life drawn on their own: a rule where its
 * session changed under it (the engine replaced under a turn, a cut turn
 * resumed, a session cleared, another model answering), and a subagent's
 * card, which opens what it did. T3's forks and threads made from a conversation have no
 * form here: a Sprout conversation is one session, and its subagents are
 * steps of its turn, never conversations of their own. T3's item inspector
 * is a step's own opened detail here, in the work log.
 */
import { useMemo, useState, type ComponentType } from 'react';
import { tickTextContent } from '../lib/tick-text.ts';
import { cn } from '../ui/cn.ts';
import { BotIcon, ChevronRightIcon, EraserIcon, ForkIcon, PlayIcon, RefreshIcon } from '../ui/icons.tsx';
import { MiddleTruncate } from '../ui/middle-truncate.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { formatSubagentElapsed, isSubagentActive, SUBAGENT_STATUS_LABEL, subagentCardDetail, type Subagent, type SubagentStatus } from './subagents.ts';
import { SubagentTooltipContent } from './subagent-tooltip.tsx';
import { SubagentWorkDialog } from './subagent-work-dialog.tsx';

function TimelineSystemDivider({ label, icon: Glyph }: { readonly label: string; readonly icon: ComponentType<{ readonly className?: string }> }) {
  return (
    <div role="separator" aria-label={label} className="mx-auto flex w-full max-w-(--chat-content-max-width) items-center gap-3 py-1 text-muted text-s">
      <span className="h-px flex-1 bg-line" />
      <span className="flex min-w-0 items-center gap-1.5">
        <Glyph className="size-3 shrink-0" />
        {label}
      </span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** Where the hub's engine was replaced under the turn. */
export function MovedRow({ label }: { readonly label: string }) {
  return <TimelineSystemDivider label={label} icon={RefreshIcon} />;
}

/** Marks where the conversation began to follow another persona (VAN-5046). */
export function PersonaRow({ label }: { readonly label: string }) {
  return <TimelineSystemDivider label={label} icon={RefreshIcon} />;
}

/** Marks where another model, or another level, began to answer, as T3 Code marks a handoff. */
export function SwitchedRow({ label }: { readonly label: string }) {
  return <TimelineSystemDivider label={label} icon={RefreshIcon} />;
}

/** Marks where a fork begins: everything above it was copied from the conversation it names. */
export function ForkedRow({ title }: { readonly title: string }) {
  return <TimelineSystemDivider label={`Forked from ${title}`} icon={ForkIcon} />;
}

/** Marks where the person pressed Resume on a turn the hub cut short. */
export function ResumedRow() {
  return <TimelineSystemDivider label="Resumed" icon={PlayIcon} />;
}

/** Marks where `/clear` started a new session in this conversation. */
export function FreshSessionRow() {
  return <TimelineSystemDivider label="New session" icon={EraserIcon} />;
}

const STATUS_DOT: Readonly<Record<SubagentStatus, string>> = { running: 'bg-accent', completed: 'bg-ok-ink', failed: 'bg-bad-ink', stopped: 'bg-muted' };

/** A subagent's face: a bot, with a dot for where it stands. */
export function SubagentAvatar({ status, className }: { readonly status?: SubagentStatus | undefined; readonly className?: string }) {
  return (
    <span aria-hidden className={cn('relative inline-flex size-6 shrink-0 items-center justify-center rounded-pill border border-line bg-raise ring-2 ring-bg', className)}>
      <BotIcon className="size-3.5 text-muted" />
      {status ? <span className={cn('absolute -right-px -bottom-px size-2 rounded-pill ring-2 ring-bg', STATUS_DOT[status])} /> : null}
    </span>
  );
}

/** How long a subagent ran, counted by the second while it runs, without drawing the row again. */
export function SubagentElapsed({ agent }: { readonly agent: Pick<Subagent, 'status' | 'startedAt' | 'completedAt'> }) {
  const { status, startedAt, completedAt } = agent;
  const ref = useMemo(() => tickTextContent((nowMs) => formatSubagentElapsed({ status, startedAt, completedAt }, nowMs) ?? '', isSubagentActive(status)), [status, startedAt, completedAt]);
  return <span ref={ref} aria-live="off" className="tabular-nums" />;
}

/** One subagent as a line: what it is, what it says now, how long it ran. It opens what it did. */
export function SubagentTimelineLink({ agent }: { readonly agent: Subagent }) {
  const [open, setOpen] = useState(false);
  const statusLabel = SUBAGENT_STATUS_LABEL[agent.status];
  const settled = !isSubagentActive(agent.status);
  const detail = subagentCardDetail(settled ? agent.result || agent.progress : agent.progress || agent.result);
  const failed = agent.status === 'failed';
  return (
    <>
      <SharedTooltipTrigger
        side="top"
        align="start"
        label={<SubagentTooltipContent agent={agent} />}
        render={
          <button
            type="button"
            data-event-type="subagent"
            aria-label={`Open ${agent.title}`}
            aria-description={statusLabel}
            onClick={() => setOpen(true)}
            className="group/subagent flex w-full min-w-0 cursor-pointer items-center border-0 bg-transparent font-sans gap-2.5 rounded-m px-2 py-1.5 text-left transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
          />
        }
      >
        <SubagentAvatar status={agent.status} />
        <span className="min-w-0 flex-1">
          <span className="block min-w-0 truncate font-medium text-ink text-xs">{agent.title}</span>
          <span className={cn('block text-xs leading-relaxed', failed ? 'text-bad-ink' : 'text-muted')}>
            {detail === null ? statusLabel : detail.includes('/') && !detail.includes(' ') ? <MiddleTruncate value={detail} showTitle={false} className="flex" /> : <span className="block truncate">{detail}</span>}
          </span>
        </span>
        {detail !== null && agent.status !== 'completed' ? <span className={cn('shrink-0 text-xs', failed ? 'text-bad-ink' : 'text-muted')}>{statusLabel}</span> : null}
        <span className="shrink-0 text-muted text-xs">
          <SubagentElapsed agent={agent} />
        </span>
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted transition-colors group-hover/subagent:text-ink" />
      </SharedTooltipTrigger>
      <SubagentWorkDialog agent={agent} open={open} onOpenChange={setOpen} />
    </>
  );
}
