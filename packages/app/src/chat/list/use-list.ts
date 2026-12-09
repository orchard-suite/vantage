/**
 * The person's conversations as the list holds them: read once, kept fresh
 * by the hub's list stream, and changed at once on screen while the hub
 * writes the change. A change the hub refuses puts the list back as the hub
 * has it and says so.
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import type { ConversationChange, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { changeConversation, deleteConversation, listConversations, type ConversationList } from '../state/api.ts';
import { toastManager } from '../ui/toast.tsx';
import { applyChange } from './drag.ts';
import { UndoStore, undoneSummary, type UndoAction } from './undo.ts';
import { openStream } from '../../lib/door.ts';

export const LIST_KEY = ['sprout', 'conversations'] as const;
/** The hub tells the list of every change here. */
export const LIST_EVENTS = '/api/sprout/events';
/** Changes that come together are read once. */
const REFRESH_DELAY_MS = 150;

const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Something went wrong.');

/** The tab's one undo notice. */
export const undoStore = new UndoStore((error) => toastManager.add({ type: 'error', title: 'Could not undo', description: words(error) }));

/** Reads the list again whenever the hub says a conversation changed. */
function useLiveList(client: QueryClient, enabled: boolean): void {
  useEffect(() => {
    const source = enabled ? openStream(LIST_EVENTS) : null;
    if (!source) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void client.invalidateQueries({ queryKey: LIST_KEY }), REFRESH_DELAY_MS);
    };
    source.addEventListener('conversations', refresh);
    return () => {
      clearTimeout(timer);
      source.close();
    };
  }, [client, enabled]);
}

export function useConversationList(live = true): { readonly conversations: readonly ConversationSummary[]; readonly loading: boolean } {
  const client = useQueryClient();
  const query = useQuery({ queryKey: LIST_KEY, queryFn: ({ signal }) => listConversations(signal), staleTime: 30_000 });
  useLiveList(client, live);
  return useMemo(() => ({ conversations: query.data?.conversations ?? [], loading: query.isPending }), [query.data, query.isPending]);
}

function patchList(client: QueryClient, edit: (list: readonly ConversationSummary[]) => readonly ConversationSummary[]): void {
  client.setQueryData<ConversationList>(LIST_KEY, (held) => (held ? { ...held, conversations: edit(held.conversations) } : held));
}

export interface ListActions {
  /** Changes conversations at once on screen and on the hub; with an undo action, offers to undo it. Answers whether the hub took every change. */
  change(changes: ReadonlyArray<{ readonly id: string; readonly change: ConversationChange }>, undo?: { readonly action: UndoAction; readonly back: (c: ConversationSummary) => ConversationChange }): Promise<boolean>;
  remove(ids: readonly string[]): Promise<void>;
}

export function useListActions(): ListActions {
  const client = useQueryClient();

  const change = useStableCallback(async (changes: ReadonlyArray<{ readonly id: string; readonly change: ConversationChange }>, undo?: { readonly action: UndoAction; readonly back: (c: ConversationSummary) => ConversationChange }): Promise<boolean> => {
    if (changes.length === 0) return true;
    const before = new Map((client.getQueryData<ConversationList>(LIST_KEY)?.conversations ?? []).map((c) => [c.id, c]));
    const now = new Date().toISOString();
    const byId = new Map(changes.map((c) => [c.id, c.change]));
    patchList(client, (list) => list.map((c) => (byId.has(c.id) ? applyChange(c, byId.get(c.id)!, now) : c)));
    if (undo) {
      const ids = changes.map((c) => c.id);
      const backs = ids.flatMap((id) => (before.has(id) ? [{ id, change: undo.back(before.get(id)!) }] : []));
      undoStore.show(undo.action, ids, async () => {
        await change(backs);
        toastManager.add({ type: 'info', title: undoneSummary(undo.action, backs.length) });
      });
    } else undoStore.forget(changes.map((c) => c.id));
    const results = await Promise.allSettled(changes.map((c) => changeConversation(c.id, c.change)));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) {
      void client.invalidateQueries({ queryKey: LIST_KEY });
      toastManager.add({ type: 'error', title: 'The list did not change', description: words(failed.reason) });
    }
    return failed === undefined;
  });

  const remove = useStableCallback(async (ids: readonly string[]) => {
    const gone = new Set(ids);
    patchList(client, (list) => list.filter((c) => !gone.has(c.id)));
    undoStore.forget(ids);
    const results = await Promise.allSettled(ids.map((id) => deleteConversation(id)));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) {
      void client.invalidateQueries({ queryKey: LIST_KEY });
      toastManager.add({ type: 'error', title: 'Not every conversation was deleted', description: words(failed.reason) });
    }
  });

  return useMemo(() => ({ change, remove }), [change, remove]);
}

/** What undoes each act, from the conversation as it was. */
export const UNDO_BACK = {
  settle: (c: ConversationSummary): ConversationChange => ({ settled: false, ...(c.activeKey ? { activeKey: c.activeKey } : {}), ...(c.pinnedAt ? { pinned: true, ...(c.pinKey ? { pinKey: c.pinKey } : {}) } : {}), ...(c.snoozedUntil ? { snoozedUntil: c.snoozedUntil } : {}) }),
  snooze: (c: ConversationSummary): ConversationChange => ({ snoozedUntil: c.snoozedUntil ?? null }),
  unpin: (c: ConversationSummary): ConversationChange => ({ pinned: true, ...(c.pinKey ? { pinKey: c.pinKey } : {}) }),
} as const;
