// upstream: t3code apps/web/src/components/chat/NativeChildWorkDialog.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
// upstream: t3code apps/web/src/components/chat/ProviderSubagentBar.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * What a subagent did, read only: what Sprout told it, each step it took,
 * and what it answered, with a bar under it that says where it stands. A
 * subagent takes no messages, so there is nothing to write here. Its steps
 * arrive with the conversation, so the dialog follows them live and needs
 * no Refresh.
 */
import { useMemo } from 'react';
import { tickTextContent } from '../lib/tick-text.ts';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '../ui/dialog.tsx';
import { BotIcon } from '../ui/icons.tsx';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { SimpleWorkEntryRow } from './work-entry-row.tsx';
import { WorkLogList } from './work-log.tsx';
import { formatSubagentElapsed, isSubagentActive, SUBAGENT_STATUS_LABEL, type Subagent } from './subagents.ts';
import { useAgentName } from '../state/agent-name.ts';

/** Where a subagent stands, as one line that counts while it runs. */
export function subagentStatusLine(agent: Pick<Subagent, 'status' | 'startedAt' | 'completedAt'>, nowMs: number): string {
  const elapsed = formatSubagentElapsed(agent, nowMs);
  return elapsed ? `${SUBAGENT_STATUS_LABEL[agent.status]} · ${elapsed}` : SUBAGENT_STATUS_LABEL[agent.status];
}

/** The read-only bar under a subagent's work: which subagent, that it runs on its own, and where it stands. */
export function SubagentBar({ agent }: { readonly agent: Subagent }) {
  const name = useAgentName();
  const live = isSubagentActive(agent.status);
  const { status, startedAt, completedAt } = agent;
  const ref = useMemo(() => tickTextContent((nowMs) => subagentStatusLine({ status, startedAt, completedAt }, nowMs), live), [status, startedAt, completedAt, live]);
  const label = agent.kind ? `${name} · ${agent.kind}` : name;
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-l border border-line bg-sunken px-3 py-2 text-s">
      <span role="status" className="sr-only">{`${label} subagent: ${SUBAGENT_STATUS_LABEL[agent.status]}`}</span>
      <BotIcon className="size-4 shrink-0 text-muted" />
      <span className="min-w-0 truncate font-medium text-ink">{label}</span>
      <span ref={ref} aria-hidden className="min-w-0 flex-1 truncate text-muted tabular-nums" />
      {agent.background ? <span className="shrink-0 text-muted">Runs on its own</span> : null}
    </div>
  );
}

export function SubagentWorkDialog({ agent, open, onOpenChange }: { readonly agent: Subagent; readonly open: boolean; readonly onOpenChange: (open: boolean) => void }) {
  const name = useAgentName();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{agent.title}</DialogTitle>
          <DialogDescription>Read only. This subagent cannot take messages.</DialogDescription>
        </DialogHeader>
        {open ? (
          <DialogPanel>
            <section aria-label={`What ${name} asked`} className="flex min-w-0 flex-col gap-2">
              <h3 className="m-0 font-medium text-ink text-s">What {name} asked</h3>
              <p className="m-0 whitespace-pre-wrap break-words text-muted text-s">{agent.prompt || `${name} gave it no words.`}</p>
            </section>
            <section aria-label="Steps" className="mt-4 flex min-w-0 flex-col gap-2">
              <h3 className="m-0 font-medium text-ink text-s">Steps</h3>
              {agent.steps.length === 0 ? (
                <p className="m-0 text-muted text-xs">{isSubagentActive(agent.status) ? 'No steps yet.' : 'It took no steps.'}</p>
              ) : (
                <WorkLogList>
                  {agent.steps.map((step) => (
                    <SimpleWorkEntryRow key={step.id} workEntry={step} />
                  ))}
                </WorkLogList>
              )}
            </section>
            {agent.result ? (
              <section aria-label="What it answered" className="mt-4 flex min-w-0 flex-col gap-2">
                <h3 className="m-0 font-medium text-ink text-s">What it answered</h3>
                <div className="min-w-0 text-s">
                  <ChatMarkdown text={agent.result} />
                </div>
              </section>
            ) : null}
          </DialogPanel>
        ) : null}
        <DialogFooter variant="bare">
          <div className="w-full">
            <SubagentBar agent={agent} />
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
