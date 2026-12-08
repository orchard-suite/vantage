// upstream: t3code composer.queue@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * A queued message opened in the message box. The box holds the edit in a
 * draft of its own, so the conversation's own draft is kept while it is
 * open, and the edit is kept for its conversation while the reader looks
 * at another. Saving sends the new words to the hub; Cancel drops them.
 *
 * When the message leaves the queue while it is open (Sprout took it, or
 * another tab sent or removed it), an unchanged edit just closes. A changed
 * one moves into the conversation's own draft when that draft is empty, and
 * is dropped otherwise, so it never writes over the person's other words.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import type { Queued } from '../state/conversation.ts';
import { toastManager } from '../ui/toast.tsx';
import type { DraftStore } from './draft-store.ts';

export interface QueuedEdit {
  readonly id: string;
  readonly originalText: string;
  /** A save is on its way: its answer, not the queue, decides what becomes of the edit. */
  readonly saving?: boolean;
}

/** The draft key the box writes an open edit to. */
export function queuedEditDraftKey(conversation: string, id: string): string {
  return `${conversation}#queued:${id}`;
}

/**
 * What happens to an open edit when its message leaves the queue: an
 * unchanged edit just closes; a changed one moves into the conversation's
 * own draft when that draft is empty, and is dropped otherwise.
 */
export function resolveQueuedEditExit(input: { readonly editChanged: boolean; readonly threadDraftEmpty: boolean }): 'kept' | 'discarded' | 'clean' {
  if (!input.editChanged) return 'clean';
  return input.threadDraftEmpty ? 'kept' : 'discarded';
}

/** The open edit of each conversation, kept while the reader moves between them. */
export interface QueuedEdits {
  get(conversation: string): QueuedEdit | null;
  begin(conversation: string, edit: QueuedEdit): void;
  end(conversation: string): void;
  subscribe(listener: () => void): () => void;
}

export function createQueuedEdits(): QueuedEdits {
  let byConversation = new Map<string, QueuedEdit>();
  const listeners = new Set<() => void>();
  const change = (next: Map<string, QueuedEdit>): void => {
    byConversation = next;
    for (const listener of listeners) listener();
  };
  return {
    get: (conversation) => byConversation.get(conversation) ?? null,
    begin(conversation, edit) {
      change(new Map(byConversation).set(conversation, edit));
    },
    end(conversation) {
      if (!byConversation.has(conversation)) return;
      const next = new Map(byConversation);
      next.delete(conversation);
      change(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const queuedEdits: QueuedEdits = createQueuedEdits();

/** What the edit asks of the hub. */
export interface QueuedEditApi {
  edit(id: string, text: string): Promise<unknown>;
  now(id: string): Promise<unknown>;
  drop(id: string): Promise<unknown>;
}

export interface QueuedEditState {
  /** The queued message open in the box, if any. */
  readonly editingId: string | null;
  /** The draft the box shows: the edit's while one is open, else the conversation's. */
  readonly draftKey: string;
  begin(request: { readonly id: string; readonly text: string }): void;
  cancel(): void;
  /** Saves the words over the queued message; `now` then sends it now. False when nothing was saved. */
  save(text: string, now: boolean): Promise<boolean>;
  /** Takes the open message out of the queue and ends the edit, as a stash of it does. False when it stays queued. */
  drop(): Promise<boolean>;
}

const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Something went wrong.');

export function useQueuedEdit(input: { readonly conversation: string | null; readonly queue: readonly Queued[] | undefined; readonly drafts: DraftStore; readonly edits?: QueuedEdits; readonly api: QueuedEditApi; readonly focus: () => void }): QueuedEditState {
  const { conversation, queue, drafts, edits = queuedEdits, api, focus } = input;
  const edit = useSyncExternalStore(
    edits.subscribe,
    () => (conversation === null ? null : edits.get(conversation)),
    () => null,
  );
  const draftKey = conversation === null ? '' : edit === null ? conversation : queuedEditDraftKey(conversation, edit.id);

  // The message left the queue while it was open.
  const left = conversation !== null && edit !== null && queue !== undefined && !queue.some((q) => q.id === edit.id);
  useEffect(() => {
    if (!left || conversation === null || edit === null || edit.saving) return;
    const key = queuedEditDraftKey(conversation, edit.id);
    const prompt = drafts.read(key).prompt;
    const recovery = resolveQueuedEditExit({ editChanged: prompt !== edit.originalText, threadDraftEmpty: prompt.trim().length > 0 && drafts.read(conversation).prompt.trim().length === 0 });
    if (recovery === 'kept') drafts.setPrompt(conversation, prompt);
    drafts.clear(key);
    edits.end(conversation);
    if (recovery === 'clean') return;
    toastManager.add({ type: recovery === 'kept' ? 'info' : 'warning', title: 'Queued message is no longer queued', description: recovery === 'kept' ? 'Your unsaved edit was kept in the message box.' : 'Your unsaved edit was discarded.' });
  }, [left, conversation, edit, drafts, edits]);

  const close = (at: string, id: string): void => {
    drafts.clear(queuedEditDraftKey(at, id));
    edits.end(at);
    requestAnimationFrame(focus);
  };

  // The queue's controls are handed these, so they stay the same functions from draw to draw.
  const begin = useStableCallback((request: { readonly id: string; readonly text: string }): void => {
    if (conversation === null) return;
    if (edit !== null && edit.id !== request.id) drafts.clear(queuedEditDraftKey(conversation, edit.id));
    drafts.setPrompt(queuedEditDraftKey(conversation, request.id), request.text);
    edits.begin(conversation, { id: request.id, originalText: request.text });
    requestAnimationFrame(focus);
  });

  const cancel = useStableCallback((): void => {
    if (conversation === null || edit === null) return;
    close(conversation, edit.id);
  });

  const save = async (text: string, now: boolean): Promise<boolean> => {
    if (conversation === null || edit === null || edit.saving || !text.trim()) return false;
    const { id } = edit;
    edits.begin(conversation, { ...edit, saving: true });
    try {
      if (text !== edit.originalText) await api.edit(id, text);
    } catch (error) {
      edits.begin(conversation, { ...edit, saving: false });
      toastManager.add({ type: 'error', title: 'Could not save the edited queued message', description: words(error) });
      return false;
    }
    // Closed before the send: a message Sprout takes at once is no edit left open.
    close(conversation, id);
    // The other way of sending, held while saving, sends the saved message now.
    if (now) await api.now(id).catch((error: unknown) => toastManager.add({ type: 'error', title: 'Could not send queued message', description: words(error) }));
    return true;
  };

  const drop = async (): Promise<boolean> => {
    if (conversation === null || edit === null || edit.saving) return false;
    const { id } = edit;
    edits.begin(conversation, { ...edit, saving: true });
    try {
      await api.drop(id);
    } catch (error) {
      edits.begin(conversation, { ...edit, saving: false });
      toastManager.add({ type: 'error', title: 'Could not remove queued message', description: words(error) });
      return false;
    }
    close(conversation, id);
    return true;
  };

  return { editingId: edit?.id ?? null, draftKey, begin, cancel, save, drop };
}
