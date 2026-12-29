/**
 * What the hub put away by itself (VAN-5087). A conversation nobody touched
 * for days is settled by the hub, not its person, so the list says so once:
 * one line under the conversations, with Undo to bring them all back and a
 * close. Each settled row says why it went. Which ones the person has seen
 * is kept on this device, as the notification settings are.
 */
import { useSyncExternalStore } from 'react';
import { SETTLE_AFTER_DAYS, type ConversationSummary, type SettledWhy } from '../../../../hub/src/sprout/contract.ts';
import { CloseIcon, InboxIcon, UndoIcon } from '../ui/icons.tsx';

export const PUT_AWAY_SEEN_KEY = 'sprout.putAway.seenAt';

/** Why a conversation went, in a few words. A finished one's row says when instead (mark.ts). */
export const SETTLED_WHY_LABEL: Record<SettledWhy, string> = {
  quiet: `Quiet for ${SETTLE_AFTER_DAYS} days`,
  finished: 'Work done',
  day: 'Its day ended',
};

/** The quiet conversations the hub settled since the person last saw the notice; all of them on a device that never saw it. */
export function putAwaySince(settled: readonly ConversationSummary[], seenAt: string | null): ConversationSummary[] {
  const floor = seenAt === null ? Number.NEGATIVE_INFINITY : Date.parse(seenAt);
  return settled.filter((c) => c.settledWhy === 'quiet' && c.settledAt !== undefined && Date.parse(c.settledAt) > floor);
}

/** The notice's words: "Sprout put away 3 quiet chats". */
export const putAwayWords = (count: number): string => `Sprout put away ${count === 1 ? '1 quiet chat' : `${count} quiet chats`}`;

const listeners = new Set<() => void>();

function readSeen(): string | null {
  try {
    return localStorage.getItem(PUT_AWAY_SEEN_KEY);
  } catch {
    return null;
  }
}

function markSeen(at: string): void {
  try {
    localStorage.setItem(PUT_AWAY_SEEN_KEY, at);
  } catch {
    // A browser that keeps no storage shows the notice again on the next visit.
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === PUT_AWAY_SEEN_KEY && listener();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function PutAwayNotice({ settled, onBringBack }: { readonly settled: readonly ConversationSummary[]; readonly onBringBack: (ids: readonly string[]) => void }) {
  const seenAt = useSyncExternalStore(subscribe, readSeen, () => null);
  const put = putAwaySince(settled, seenAt);
  if (put.length === 0) return null;
  // Seen up to the newest one shown, so one the hub puts away after this shows again.
  const newest = put.reduce((a, c) => (c.settledAt! > a ? c.settledAt! : a), put[0]!.settledAt!);
  const words = putAwayWords(put.length);
  return (
    <div role="status" className="flex h-7 shrink-0 items-center gap-1 border-line border-t px-3 text-muted text-xs">
      <InboxIcon className="size-3 shrink-0 text-accent-ink" />
      <span className="min-w-0 flex-1 truncate" title={words}>
        {words}
      </span>
      <button
        type="button"
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-sans text-accent-ink text-xs hover:underline"
        onClick={() => {
          onBringBack(put.map((c) => c.id));
          markSeen(newest);
        }}
      >
        <UndoIcon className="size-3" />
        Undo
      </button>
      <button type="button" aria-label="Dismiss" className="inline-flex shrink-0 cursor-pointer border-0 bg-transparent p-0 text-muted hover:text-ink" onClick={() => markSeen(newest)}>
        <CloseIcon className="size-3" />
      </button>
    </div>
  );
}
