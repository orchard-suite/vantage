// upstream: t3code apps/web/src/components/chat/TimelineV2EventRow.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * A fact of the conversation's life, drawn by its type: one subagent's
 * card, a group of subagents started together, or a rule where the
 * session changed or the conversation was forked from another. A group opens to each subagent, and stays as the reader
 * left it. Sprout's request cards (a secret, a held act) stay their own
 * rows, where the turn asked for them.
 */
import { memo, useState } from 'react';
import { cn } from '../ui/cn.ts';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../ui/small.tsx';
import { ForkedRow, FreshSessionRow, MovedRow, PersonaRow, ResumedRow, SubagentAvatar, SubagentElapsed, SubagentTimelineLink, SwitchedRow } from './lifecycle-row.tsx';
import type { TimelineRowOf } from './rows.ts';
import { subagentGroupSummary, subagentGroupTiming, summarizeSubagentStatuses, type Subagent } from './subagents.ts';
import { useWorkLog } from './work-log-context.ts';
import { WorkLogBlock } from './work-log.tsx';

export function EventTimelineRow({ row }: { readonly row: TimelineRowOf<'event'> }) {
  const { event } = row;
  switch (event.type) {
    case 'subagent':
      return event.agents.length > 1 ? (
        <SubagentGroup id={row.id} agents={event.agents} />
      ) : event.agents[0] ? (
        <WorkLogBlock>
          <SubagentTimelineLink agent={event.agents[0]} />
        </WorkLogBlock>
      ) : null;
    case 'fresh-session':
      return <FreshSessionRow />;
    case 'resumed':
      return <ResumedRow />;
    case 'moved':
      return <MovedRow label={event.label} />;
    case 'forked':
      return <ForkedRow title={event.title} />;
    case 'persona':
      return <PersonaRow label={event.label} />;
    case 'switched':
      return <SwitchedRow label={event.label} />;
  }
}

const SubagentGroup = memo(function SubagentGroup({ id, agents }: { readonly id: string; readonly agents: readonly Subagent[] }) {
  const { state } = useWorkLog();
  const groupId = `subagent-group:${id}`;
  const [expanded, setExpanded] = useState(() => state.expandedEntries.has(groupId));
  const summary = subagentGroupSummary(agents);
  const label = `${agents.length} subagents`;
  const statusSummary = summarizeSubagentStatuses(agents.map(({ status }) => status));
  const toggleExpanded = (open: boolean) => {
    if (open) state.expandedEntries.add(groupId);
    else state.expandedEntries.delete(groupId);
    setExpanded(open);
  };
  return (
    <WorkLogBlock>
      <Collapsible open={expanded} onOpenChange={toggleExpanded} data-subagent-group>
        <CollapsibleTrigger aria-label={label} aria-description={statusSummary} className={cn('flex w-full min-w-0 items-center gap-2.5 border-0 bg-transparent py-2 pr-3 font-sans text-left transition-opacity hover:opacity-100', expanded || summary.active ? 'text-ink opacity-100' : 'text-muted opacity-55')}>
          <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden>
            {agents.slice(0, 3).map((agent) => (
              <SubagentAvatar key={agent.id} />
            ))}
            {agents.length > 3 ? <span className="relative inline-flex size-6 items-center justify-center rounded-pill bg-raise font-medium text-muted text-xs ring-2 ring-bg">+{agents.length - 3}</span> : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-xs">{label}</span>
            <span className={cn('block truncate text-muted text-xs', summary.active ? 'text-accent-ink' : summary.failed && 'text-bad-ink')}>{statusSummary}</span>
          </span>
          <span className="shrink-0 text-muted text-xs tabular-nums">
            <SubagentElapsed agent={subagentGroupTiming(agents)} />
          </span>
          <ChevronDownIcon className={cn('size-3.5 shrink-0 text-muted transition-transform', expanded && 'rotate-180')} />
        </CollapsibleTrigger>
        <CollapsiblePanel animate={false}>
          {expanded ? (
            <div className="mt-1 mb-1 rounded-l border border-line bg-raise p-1">
              {agents.map((agent) => (
                <SubagentTimelineLink key={agent.id} agent={agent} />
              ))}
            </div>
          ) : null}
        </CollapsiblePanel>
      </Collapsible>
    </WorkLogBlock>
  );
});
