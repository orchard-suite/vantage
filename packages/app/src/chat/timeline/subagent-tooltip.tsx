// upstream: t3code apps/web/src/components/chat/SubagentTooltipContent.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * What a subagent's card says on hover: its title, the kind of subagent it
 * is, how long it ran, where it stands, and what it says now. T3's model,
 * effort, speed, branch, and project rows have no form here: a subagent of
 * Sprout's runs on Sprout's model, in no workspace.
 */
import { cn } from '../ui/cn.ts';
import { BotIcon, CheckIcon, ErrorIcon, RefreshIcon, StopIcon } from '../ui/icons.tsx';
import { SubagentElapsed } from './lifecycle-row.tsx';
import { SUBAGENT_STATUS_LABEL, subagentCardPreview, type Subagent } from './subagents.ts';
import { useAgentName } from '../state/agent-name.ts';

const STATUS_ICON = { running: RefreshIcon, completed: CheckIcon, failed: ErrorIcon, stopped: StopIcon } as const;

export function SubagentTooltipContent({ agent }: { readonly agent: Subagent }) {
  const name = useAgentName();
  const preview = subagentCardPreview(agent);
  const StatusIcon = STATUS_ICON[agent.status];
  const failed = agent.status === 'failed';
  return (
    <div className="flex w-72 max-w-full min-w-0 flex-col gap-1.5 text-xs">
      <p className="m-0 font-medium text-ink text-s leading-snug">{agent.title}</p>
      <div className="flex min-w-0 items-center gap-2 text-ink2">
        <BotIcon className="size-3 shrink-0" />
        <span className="min-w-0 truncate">{agent.kind ? `${name} · ${agent.kind}` : name}</span>
        {agent.background ? <span className="shrink-0 text-muted">· Runs on its own</span> : null}
      </div>
      <div className={cn('flex items-center gap-2', failed ? 'text-bad-ink' : 'text-ink2')}>
        <StatusIcon className="size-3 shrink-0" />
        <span>{SUBAGENT_STATUS_LABEL[agent.status]}</span>
        <span className="text-muted">
          <SubagentElapsed agent={agent} />
        </span>
      </div>
      {preview ? <p className="m-0 line-clamp-4 whitespace-pre-wrap break-words text-muted">{preview}</p> : null}
    </div>
  );
}
