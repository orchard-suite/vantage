// upstream: t3code composer.context@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code apps/web/src/components/chat/composerThreadImport.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code apps/web/src/lib/threadContextAttachment.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Another conversation as context for a message: picked from the `@` menu,
 * or a link to it dropped on the box, it comes in as its transcript, a
 * Markdown file beside the words. T3 hands a thread on the same machine to
 * the agent by reference and reads it there; Sprout's agent has no tool
 * that reads a conversation, so every one comes in as T3's transcript from
 * another machine does. T3's terminal, review, preview, element, pull
 * request, and machine contexts have no form here: Sprout has none of them.
 */
import { useRef, useState, type DragEvent } from 'react';
import { ATTACHMENTS_PER_MESSAGE, transcriptPath, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { getText, Refused } from '../../lib/api.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { toastManager } from '../ui/toast.tsx';
import { draftFiles, type AttachmentStore } from './attachment-store.ts';

export function remainingComposerAttachmentSlots(attachmentCount: number, pendingThreadImports: number) {
  return Math.max(0, ATTACHMENTS_PER_MESSAGE - attachmentCount - pendingThreadImports);
}

/** Loads one transcript and attaches it, holding a slot while it loads so two drops never overfill a message. */
export async function importComposerThreadAttachment(input: {
  readonly targetKey: string;
  readonly pendingImports: Map<string, number>;
  readonly countReservedAttachments: () => number;
  readonly load: () => Promise<File>;
  readonly isActive: () => boolean;
  readonly attach: (file: File) => Promise<boolean>;
  readonly onLimitReached: () => void;
}): Promise<void> {
  if (input.countReservedAttachments() >= ATTACHMENTS_PER_MESSAGE) {
    input.onLimitReached();
    return;
  }
  input.pendingImports.set(input.targetKey, (input.pendingImports.get(input.targetKey) ?? 0) + 1);
  let reserved = true;
  const release = () => {
    if (!reserved) return;
    reserved = false;
    const remaining = (input.pendingImports.get(input.targetKey) ?? 0) - 1;
    if (remaining > 0) input.pendingImports.set(input.targetKey, remaining);
    else input.pendingImports.delete(input.targetKey);
  };
  try {
    const file = await input.load();
    if (!input.isActive()) return;
    release();
    await input.attach(file);
  } finally {
    release();
  }
}

/** Sixteen hex digits that tell one snapshot of one conversation from another. */
function snapshotTag(text: string): string {
  let h = 0xcbf29ce484222325n;
  for (const ch of text) h = BigInt.asUintN(64, (h ^ BigInt(ch.codePointAt(0) ?? 0)) * 0x100000001b3n);
  return h.toString(16).padStart(16, '0');
}

/** The transcript as a file: named for its title and this snapshot of it, so the same one added twice is one file. */
export function conversationContextFile(conversation: Pick<ConversationSummary, 'id' | 'title'>, markdown: string): File {
  const sanitized = conversation.title.replace(/[^\p{L}\p{M}\p{N}._ -]/gu, '_');
  const title = Array.from(sanitized).slice(0, 64).join('') || 'Conversation';
  return new File([markdown], `${title}-${snapshotTag(`${conversation.id}:${markdown}`)}.md`, { type: 'text/markdown' });
}

/** A drag that carries a conversation: its id and title, under its own type. */
export const COMPOSER_CONVERSATION_DRAG_TYPE = 'application/x-vantage-conversation';

export function conversationDragData(summary: Pick<ConversationSummary, 'id' | 'title'>): string {
  return JSON.stringify({ id: summary.id, title: summary.title });
}

/** The conversation a drag carries, or nothing. */
export function draggedConversation(data: Pick<DataTransfer, 'types' | 'getData'>): { readonly id: string; readonly title: string } | null {
  if (!Array.from(data.types).includes(COMPOSER_CONVERSATION_DRAG_TYPE)) return null;
  try {
    const v: unknown = JSON.parse(data.getData(COMPOSER_CONVERSATION_DRAG_TYPE));
    if (typeof v !== 'object' || v === null || !('id' in v) || typeof v.id !== 'string' || v.id === '') return null;
    return { id: v.id, title: 'title' in v && typeof v.title === 'string' ? v.title : 'Conversation' };
  } catch {
    return null;
  }
}

export interface ConversationContextInput {
  readonly draftKey: string;
  /** The box takes no files now. */
  readonly disabled: boolean;
  readonly store?: AttachmentStore;
  /** Reads a transcript; the hub's by default. */
  readonly read?: (id: string) => Promise<string>;
}

const readTranscript = (id: string): Promise<string> => getText(transcriptPath(id));

/** Adds a conversation's transcript to the draft, and takes a conversation dropped on the box. */
export function useConversationContext({ draftKey, disabled, store = draftFiles, read = readTranscript }: ConversationContextInput) {
  const pending = useRef(new Map<string, number>());
  const key = useRef(draftKey);
  key.current = draftKey;
  const [over, setOver] = useState(false);

  const add = useStableCallback(async (conversation: { readonly id: string; readonly title: string }): Promise<void> => {
    if (disabled) return;
    const target = draftKey;
    const loading = toastManager.add({ type: 'loading', title: `Adding ${conversation.title.trim() || 'the conversation'}`, timeout: 0, data: { hideCopyButton: true } });
    try {
      await importComposerThreadAttachment({
        targetKey: target,
        pendingImports: pending.current,
        countReservedAttachments: () => store.files(target).length + (pending.current.get(target) ?? 0),
        load: async () => conversationContextFile(conversation, await read(conversation.id)),
        isActive: () => key.current === target,
        attach: async (file) => {
          const { added, refused } = store.add(target, [file]);
          if (refused.length) toastManager.add({ type: 'warning', title: 'The conversation was left out', description: refused.join('\n') });
          return added > 0;
        },
        onLimitReached: () => toastManager.add({ type: 'warning', title: 'The message is full', description: `A message takes at most ${ATTACHMENTS_PER_MESSAGE} files.` }),
      });
    } catch (error) {
      const tooLong = error instanceof Refused && error.status === 413;
      toastManager.add({ type: 'error', title: 'The conversation could not be added', description: tooLong ? 'It is longer than a text file may be. Try a shorter one.' : error instanceof Error ? error.message : 'Try again in a moment.' });
    } finally {
      toastManager.close(loading);
    }
  });

  const dropProps = {
    onDragOverCapture: (event: DragEvent<HTMLElement>): void => {
      if (disabled || !Array.from(event.dataTransfer.types).includes(COMPOSER_CONVERSATION_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setOver(true);
    },
    onDragLeaveCapture: (event: DragEvent<HTMLElement>): void => {
      const next = event.relatedTarget;
      if (next instanceof Node && event.currentTarget.contains(next)) return;
      setOver(false);
    },
    onDropCapture: (event: DragEvent<HTMLElement>): void => {
      const conversation = draggedConversation(event.dataTransfer);
      setOver(false);
      if (!conversation) return;
      // Claimed before the editor sees it, so the link never lands as words.
      event.preventDefault();
      event.stopPropagation();
      void add(conversation);
    },
  };

  return { add, over, dropProps };
}
