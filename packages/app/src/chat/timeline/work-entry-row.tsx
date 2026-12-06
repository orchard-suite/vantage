// upstream: t3code timeline.work@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * One step of the work log as a row: a thought, or a tool call. A press
 * opens it: a thought shows all it said, as formatted text, and a tool
 * call shows what it was given and what it answered. A call that failed
 * carries a mark.
 */
import { memo, useState, type KeyboardEvent } from 'react';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { cn } from '../ui/cn.ts';
import { ChevronRightIcon, CloseIcon } from '../ui/icons.tsx';
import type { WorkLogEntry, WorkLogEntryOf } from '../work-log/entry.ts';
import { buildToolCallExpandedBody, workEntryDisplayLabel, workEntryIndicatesToolFailure } from '../work-log/presentation.ts';
import { TimelineRowTimestamp } from './row-parts.tsx';
import { failedToolIconClassName, ToolActivityIconView, workEntryIconName } from './tool-activity-icon.tsx';
import { useWorkLog } from './work-log-context.ts';
import { WorkLogDetails, WorkLogRow } from './work-log.tsx';

const toolCallExpandedBodyClassName = 'm-0 max-h-64 cursor-text select-text overflow-auto whitespace-pre-wrap break-words font-mono text-muted text-xs leading-relaxed';

const isStreaming = (entry: WorkLogEntry): boolean => entry.status === 'inProgress';

/** Thoughts in full, as formatted text. One still arriving keeps the reader at its end. */
export function ReasoningTraceContent({ entries }: { readonly entries: readonly WorkLogEntryOf<'reasoning'>[] }) {
  return (
    <WorkLogDetails followLive={entries.some(isStreaming)}>
      {entries.map((entry) => (
        <ChatMarkdown key={entry.id} className="text-ink" text={entry.detail} isStreaming={isStreaming(entry)} streamingId={entry.id} lineBreaks />
      ))}
    </WorkLogDetails>
  );
}

function canExpand(entry: WorkLogEntry): boolean {
  if (entry.itemType === 'reasoning') return entry.detail.trim() !== '';
  return entry.input !== undefined || Boolean(entry.output?.trim());
}

export const SimpleWorkEntryRow = memo(function SimpleWorkEntryRow({ workEntry }: { readonly workEntry: WorkLogEntry }) {
  const { expandedEntries } = useWorkLog().state;
  const [expanded, setExpanded] = useState(() => expandedEntries.has(workEntry.id));
  const toggleExpanded = () => {
    const next = !expanded;
    if (next) expandedEntries.add(workEntry.id);
    else expandedEntries.delete(workEntry.id);
    setExpanded(next);
  };
  const isReasoning = workEntry.itemType === 'reasoning';
  const previewText = isReasoning && expanded ? (isStreaming(workEntry) ? 'Thinking' : 'Thought') : workEntryDisplayLabel(workEntry);
  const failed = workEntryIndicatesToolFailure(workEntry);
  const expandable = canExpand(workEntry);
  const expandedBody = expanded && !isReasoning ? buildToolCallExpandedBody(workEntry, previewText) : null;
  const rowToggleProps = expandable
    ? {
        role: 'button' as const,
        tabIndex: 0 as const,
        'aria-label': failed ? `${previewText}, tool call failed` : previewText,
        'aria-expanded': expanded,
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            toggleExpanded();
          }
        },
      }
    : undefined;

  return (
    <WorkLogRow
      data-work-entry-id={workEntry.id}
      data-work-entry-expanded={expanded}
      onClick={expandable ? toggleExpanded : undefined}
      toggle={rowToggleProps}
      icon={
        <span className={cn('flex size-4 items-center justify-center', failed ? failedToolIconClassName : 'text-muted')} role={failed ? 'img' : undefined} aria-label={failed ? 'Tool call failed' : undefined}>
          <ToolActivityIconView name={workEntryIconName(workEntry)} className="block size-4 shrink-0" muted />
        </span>
      }
      label={
        <div className="min-w-0 flex-1 overflow-hidden">
          <p className="m-0 flex w-full min-w-0 items-baseline gap-1.5 text-m leading-relaxed">
            <span className="min-w-0 flex-1 truncate text-muted">{previewText}</span>
          </p>
        </div>
      }
      trailing={
        <>
          <TimelineRowTimestamp at={workEntry.createdAt} />
          {failed ? <CloseIcon className={cn('size-3 shrink-0', failedToolIconClassName)} /> : null}
          {expandable ? (
            <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
              <ChevronRightIcon className={cn('size-3 shrink-0 text-muted opacity-70 transition-transform duration-(--d-2)', expanded && 'rotate-90')} />
            </span>
          ) : null}
        </>
      }
    >
      {expanded && isReasoning ? <ReasoningTraceContent entries={[workEntry]} /> : null}
      {expandedBody ? (
        <WorkLogDetails kind="panel">
          <pre className={toolCallExpandedBodyClassName}>{expandedBody}</pre>
        </WorkLogDetails>
      ) : null}
    </WorkLogRow>
  );
});
