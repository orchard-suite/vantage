// upstream: t3code thread.side-chat@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * A side chat as a tab of its conversation's panel: a header that names it,
 * adds it to the conversation's next message, deletes it, and closes the
 * tab, over the side chat's own chat. Its keys answer only inside its pane
 * (`data-side-chat-pane`). A side chat that is gone says so. A builder the
 * conversation started shows here too, under its tab alone: it is the
 * item's run, so nothing here adds, renames, or deletes it.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { composerDrafts } from '../composer/draft-store.ts';
import { chatSource } from '../lib/chat-link.ts';
import { useConversationList, LIST_KEY } from '../list/use-list.ts';
import { deleteConversation } from '../state/api.ts';
import { conversations, useConversation } from '../state/store.ts';
import { TO_BUILDER } from '../../views/item-timeline.tsx';
import { ChatView } from '../thread/chat-view.tsx';
import { Button } from '../ui/button.tsx';
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '../ui/dialog.tsx';
import { CloseIcon, TrashIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { toastManager } from '../ui/toast.tsx';
import { rightPanelStore, type ThreadSurface } from './panel-store.ts';

export interface SideThreadPaneProps {
  /** The conversation whose panel shows the tab. */
  readonly parentId: string;
  readonly surface: ThreadSurface;
  readonly configured: boolean;
  readonly onClose: () => void;
  /** The side chat was forked: the page shows the fork. */
  readonly onFork: (made: ConversationSummary) => void;
}

const noop = (): void => undefined;

export function SideThreadPane({ parentId, surface, configured, onClose, onFork }: SideThreadPaneProps) {
  const { threadId } = surface;
  const client = useQueryClient();
  const summary = useConversationList(false).conversations.find((c) => c.id === threadId);
  const held = useConversation(threadId, summary);
  const missing = held?.stream === 'closed';
  const title = summary?.title || held?.conversation.title || 'Side chat';
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const askedFrom = useRef<HTMLButtonElement>(null);
  // Closing an unused side chat deletes it, which would leave the link unreadable.
  const canAddToChat = !missing && summary?.sentAt !== undefined;

  /** Links the side chat at the end of the main conversation's next message. */
  const addToChat = (): void => {
    const draft = composerDrafts.read(parentId).prompt;
    composerDrafts.setPrompt(parentId, `${draft}${draft && !/\s$/.test(draft) ? ' ' : ''}${chatSource({ id: threadId, title })} `);
  };

  const remove = async (): Promise<void> => {
    setAsking(false);
    setDeleting(true);
    try {
      await deleteConversation(threadId);
      composerDrafts.clear(threadId);
      conversations.forget(threadId);
      rightPanelStore.closeSurface(parentId, surface.id);
      void client.invalidateQueries({ queryKey: LIST_KEY });
    } catch (error) {
      toastManager.add({ type: 'error', title: 'Could not delete the side chat', ...(error instanceof Error ? { description: error.message } : {}) });
    } finally {
      setDeleting(false);
    }
  };

  if (surface.builder)
    return (
      <div data-side-chat-pane={threadId} data-testid="builder-pane" className="flex h-full min-h-0 flex-col">
        {missing ? <p className="m-0 p-3 text-muted text-xs">This builder's conversation is gone. What it did is on {surface.builder}.</p> : <ChatView embedded conversationId={threadId} summary={summary} configured={configured} onOpen={noop} onNew={noop} onFork={onFork} asks={TO_BUILDER} />}
      </div>
    );

  return (
    <div data-side-chat-pane={threadId} data-testid="side-thread-pane" className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-line border-b pr-1 pl-3">
        <h2 className="m-0 min-w-0 flex-1 truncate font-medium text-xs">{title}</h2>
        <SharedTooltipTrigger
          render={
            <Button variant="ghost" size="xs" aria-disabled={!canAddToChat || undefined} onClick={() => (canAddToChat ? addToChat() : undefined)}>
              Add to chat
            </Button>
          }
          label={canAddToChat ? "Links this side chat in the main conversation's next message." : 'Available after the first message.'}
          side="bottom"
        />
        <Button ref={askedFrom} variant="ghost" size="icon-xs" aria-label="Delete side chat" disabled={missing || deleting} onClick={() => setAsking(true)}>
          <TrashIcon />
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Close side chat" onClick={onClose}>
          <CloseIcon />
        </Button>
      </div>
      {missing ? (
        <p className="m-0 p-3 text-muted text-xs">This side chat was deleted.</p>
      ) : (
        <ChatView embedded conversationId={threadId} summary={summary} configured={configured} onOpen={noop} onNew={noop} onFork={onFork} />
      )}
      <AlertDialog open={asking} onOpenChange={(open) => (open ? undefined : setAsking(false))}>
        <AlertDialogPopup finalFocus={askedFrom}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete side chat "{title}"?</AlertDialogTitle>
            <AlertDialogDescription>This permanently clears its conversation history.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
            <Button variant="destructive" onClick={() => void remove()}>
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
