// upstream: t3code timeline.rewind@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Going back in a conversation: back to before one of the person's
 * messages, with its words and files returned to the box, and a fork of
 * the conversation after one of Sprout's turns. The box is only filled,
 * and the fork only opened, while the person still looks at the
 * conversation they started from.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { ConversationSummary, Send, SproutAttachment } from '../../../../hub/src/sprout/contract.ts';
import type { AttachmentStore } from '../composer/attachment-store.ts';
import type { DraftStore } from '../composer/draft-store.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import type { Conversation } from '../state/conversation.ts';
import type { TimelineRewind } from '../timeline/rewind-controls.tsx';
import { toastManager } from '../ui/toast.tsx';

/** What going back asks of the hub. */
export interface RewindApi {
  send(id: string, what: Send): Promise<unknown>;
  /** A file a message sent, read back as the file it was. */
  file(id: string, attachment: SproutAttachment): Promise<File>;
  fork(id: string, turn: string): Promise<ConversationSummary>;
}

/** The message to go back before, with what returns to the box; none when it is not the person's, or the conversation is at work. */
export function rewindableMessage(conversation: Conversation | undefined, message: string): { readonly text: string; readonly attachments: readonly SproutAttachment[] } | undefined {
  if (!conversation || conversation.state === 'working' || conversation.queue.length > 0) return undefined;
  const entry = conversation.entries.find((e) => e.id === message);
  return entry?.kind === 'message' && entry.back ? { text: entry.text, attachments: entry.attachments ?? [] } : undefined;
}

const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Something went wrong.');

export function useTimelineRewind(input: {
  readonly shown: string | null;
  readonly conversation: Conversation | undefined;
  readonly api: RewindApi;
  readonly drafts: DraftStore;
  readonly files: AttachmentStore;
  /** Puts the caret at the end of the box's words. */
  readonly focusBox: () => void;
  /** Shows the fork the person made. */
  readonly onFork: (made: ConversationSummary) => void;
}): TimelineRewind | undefined {
  const { shown, api, drafts, files, focusBox, onFork } = input;
  // The conversation on screen now, which an answer that comes late checks against.
  const current = useRef(shown);
  useEffect(() => {
    current.current = shown;
  }, [shown]);

  const back = useStableCallback(async (message: string): Promise<void> => {
    const from = shown;
    const returned = from === null ? undefined : rewindableMessage(input.conversation, message);
    if (from === null || !returned) {
      toastManager.add({ type: 'warning', title: 'Not now', description: 'Stop the turn, and let the queue empty, before you go back.' });
      return;
    }
    try {
      // The files are read before anything is undone: a file that cannot be read leaves the conversation as it was.
      const restored = await Promise.all(returned.attachments.map((a) => api.file(from, a)));
      await api.send(from, { type: 'rewind', message });
      if (current.current !== from) return;
      drafts.setPrompt(from, returned.text);
      const { refused } = files.add(from, restored);
      if (refused.length > 0) toastManager.add({ type: 'warning', title: 'Some files did not return to the box', description: refused.join(' ') });
      requestAnimationFrame(() => {
        if (current.current === from) focusBox();
      });
    } catch (error) {
      toastManager.add({ type: 'error', title: 'The conversation did not go back', description: words(error) });
    }
  });

  const fork = useStableCallback(async (turn: string): Promise<void> => {
    const from = shown;
    if (from === null) return;
    try {
      const made = await api.fork(from, turn);
      if (current.current === from) onFork(made);
    } catch (error) {
      toastManager.add({ type: 'error', title: 'The response was not forked', description: words(error) });
    }
  });

  return useMemo(() => (shown === null ? undefined : { back, fork }), [shown, back, fork]);
}
