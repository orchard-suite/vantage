// upstream: t3code timeline.rewind@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Going back in a conversation: "Edit from here" on a message of the
 * person's takes the conversation back to before it, after they confirm,
 * and puts its words and files back in the box; "Fork from this response"
 * on a turn's last reply copies the conversation up to there into a new
 * one that goes on by itself. T3 also restores the files an agent changed
 * in the repository; Sprout changes no files of its own, so there is
 * nothing more to restore.
 */
import { createContext, use, useState } from 'react';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '../ui/dialog.tsx';
import { ForkIcon, PencilIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { useAgentName } from '../state/agent-name.ts';

/** What the conversation's host does when the person goes back or forks. */
export interface TimelineRewind {
  /** Goes back to before the message, once confirmed; its words and files return to the box. */
  readonly back: (message: string) => Promise<void>;
  /** Copies the conversation up to the end of the turn, and opens the copy. */
  readonly fork: (turn: string) => Promise<void>;
}

export const TimelineRewindCtx = createContext<TimelineRewind | null>(null);

export function EditFromHereButton({ message }: { readonly message: string }) {
  const agent = useAgentName();
  const rewind = use(TimelineRewindCtx);
  const [asking, setAsking] = useState(false);
  if (!rewind) return null;
  return (
    <>
      <SharedTooltipTrigger render={<Button type="button" size="xs" variant="ghost-muted" aria-label="Edit from here" onClick={() => setAsking(true)} />} label="Edit from here">
        <PencilIcon className="size-3" />
      </SharedTooltipTrigger>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>Edit from here?</AlertDialogTitle>
            <AlertDialogDescription>Rewind the conversation to before this message. {agent} forgets what came after it, and your words and files return to the box.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
            <Button
              variant="destructive-outline"
              onClick={() => {
                setAsking(false);
                void rewind.back(message);
              }}
            >
              Edit from here
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

export function ForkFromResponseButton({ turn }: { readonly turn: string }) {
  const rewind = use(TimelineRewindCtx);
  const [busy, setBusy] = useState(false);
  if (!rewind) return null;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost-muted"
          disabled={busy}
          aria-label="Fork from this response"
          onClick={() => {
            setBusy(true);
            void rewind.fork(turn).finally(() => setBusy(false));
          }}
        />
      }
      label="Fork from this response"
    >
      <ForkIcon className={cn('size-3', busy && 'opacity-50')} />
    </SharedTooltipTrigger>
  );
}
