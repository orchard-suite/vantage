// upstream: t3code apps/web/src/components/chat/BackgroundWorkDetails.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * The work line's Details: each subagent that runs behind the conversation,
 * what it was told, where it stands, and a way into what it did. Sprout
 * runs no shell, so T3's background commands and their output have no form
 * here; its background work is its subagents.
 */
import { useState } from 'react';
import { Button, InlineButton } from '../ui/button.tsx';
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from '../ui/dialog.tsx';
import { SUBAGENT_STATUS_LABEL, type Subagent } from './subagents.ts';
import { SubagentWorkDialog } from './subagent-work-dialog.tsx';

export function BackgroundWorkDetails({ agents }: { readonly agents: readonly Subagent[] }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const opened = agents.find((agent) => agent.id === shown);
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger render={<InlineButton />}>Details</DialogTrigger>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Background work</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-5">
              {agents.map((agent) => (
                <section key={agent.id} aria-label={agent.title} className="space-y-2 text-s">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="m-0 font-medium text-ink">{agent.title}</h3>
                    <span className="shrink-0 text-muted text-xs">{SUBAGENT_STATUS_LABEL[agent.status]}</span>
                  </div>
                  {agent.prompt ? <p className="m-0 line-clamp-3 whitespace-pre-wrap break-words text-muted">{agent.prompt}</p> : null}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setOpen(false);
                      setShown(agent.id);
                    }}
                  >
                    Open subagent
                  </Button>
                </section>
              ))}
            </div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
      {opened ? <SubagentWorkDialog agent={opened} open onOpenChange={(next) => setShown(next ? opened.id : null)} /> : null}
    </>
  );
}
