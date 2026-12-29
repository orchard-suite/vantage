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
import { openStream, type EventStream } from '../../lib/door.ts';
import { FRAME_KEY, type FrameModel } from '../../lib/frame.ts';

export const LIST_KEY = ['sprout', 'conversations'] as const;
/** The hub tells the list of every change here. */
export const LIST_EVENTS = '/api/sprout/events';
/** Changes that come together are read once. */
const REFRESH_DELAY_MS = 150;

const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Something went wrong.');

/** The tab's one undo notice. */
export const undoStore = new UndoStore((error) => toastManager.add({ type: 'error', title: 'Could not undo', description: words(error) }));

/**
 * The tab's one list stream, shared by every list on screen. A browser gives
 * one host six connections over HTTP/1.1 and each stream holds one, so a
 * stream for every list would leave the page none to ask with.
 */
const heard = new Set<() => void>();
let shared: EventStream | null = null;

function hearChanges(on: () => void): () => void {
  heard.add(on);
  if (!shared) {
    shared = openStream(LIST_EVENTS);
    shared?.addEventListener('conversations', () => heard.forEach((h) => h()));
  }
  return () => {
    heard.delete(on);
    if (heard.size) return;
    shared?.close();
    shared = null;
  };
}

/** Reads the list again whenever the hub says a conversation changed. */
function useLiveList(client: QueryClient, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = hearChanges(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void client.invalidateQueries({ queryKey: LIST_KEY }), REFRESH_DELAY_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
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

/** What offers to undo an act: its name, and what puts each conversation back from how it was. */
export interface ActUndo {
  readonly action: UndoAction;
  readonly back: (c: ConversationSummary) => ConversationChange;
}

export interface ListActions {
  /** Changes conversations at once on screen and on the hub; with an undo action, offers to undo it. Answers whether the hub took every change. */
  change(changes: ReadonlyArray<{ readonly id: string; readonly change: ConversationChange }>, undo?: ActUndo): Promise<boolean>;
  remove(ids: readonly string[]): Promise<void>;
}

export function useListActions(): ListActions {
  const client = useQueryClient();

  const change = useStableCallback(async (changes: ReadonlyArray<{ readonly id: string; readonly change: ConversationChange }>, undo?: ActUndo): Promise<boolean> => {
    if (changes.length === 0) return true;
    const before = new Map((client.getQueryData<ConversationList>(LIST_KEY)?.conversations ?? []).map((c) => [c.id, c]));
    const now = new Date().toISOString();
    const byId = new Map(changes.map((c) => [c.id, c.change]));
    // A chat that moves shows its new space's name before the hub answers.
    const nameOf = (slug: string): string => client.getQueryData<FrameModel>(FRAME_KEY)?.workspaces.find((w) => w.slug === slug)?.name ?? slug;
    patchList(client, (list) => list.map((c) => (byId.has(c.id) ? applyChange(c, byId.get(c.id)!, now, nameOf) : c)));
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
  settle: (c: ConversationSummary): ConversationChange => ({ settled: false, ...(c.pinnedAt ? { pinned: true, ...(c.pinKey ? { pinKey: c.pinKey } : {}) } : {}), ...(c.snoozedUntil ? { snoozedUntil: c.snoozedUntil } : {}) }),
  snooze: (c: ConversationSummary): ConversationChange => ({ snoozedUntil: c.snoozedUntil ?? null }),
  unpin: (c: ConversationSummary): ConversationChange => ({ pinned: true, ...(c.pinKey ? { pinKey: c.pinKey } : {}) }),
  move: (c: ConversationSummary): ConversationChange => ({ space: c.space?.slug ?? null }),
} as const;
