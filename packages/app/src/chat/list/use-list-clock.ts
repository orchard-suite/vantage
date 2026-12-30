/**
 * Time as the list reads it, and the person's last look at a conversation.
 * The clock moves each minute, for the wake labels, and at the moment the
 * next snoozed conversation wakes, so it comes back on time. A conversation
 * on screen in a tab the person looks at is seen: once when it opens, and
 * again whenever a turn ends or its state changes while they look. Marking
 * it unread holds until the next of those.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { changeConversation, type ConversationList } from '../state/api.ts';
import { applyChange } from './drag.ts';
import { LIST_KEY } from './use-list.ts';

const TICK_MS = 60_000;

/** The next time after `now` a snoozed conversation wakes. */
export function nextWake(conversations: readonly ConversationSummary[], now: number): number | null {
  let next: number | null = null;
  for (const c of conversations) {
    const at = c.snoozedUntil ? Date.parse(c.snoozedUntil) : NaN;
    if (at > now && (next === null || at < next)) next = at;
  }
  return next;
}

export function useListClock(conversations: readonly ConversationSummary[]): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const tick = () => setNow(new Date().toISOString());
    const every = setInterval(tick, TICK_MS);
    const wake = nextWake(conversations, Date.now());
    // A timer longer than this overflows; the minute tick covers a wake further off.
    const at = wake === null ? null : Math.min(wake - Date.now() + 50, 2 ** 31 - 1);
    const once = at === null ? undefined : setTimeout(tick, at);
    return () => {
      clearInterval(every);
      clearTimeout(once);
    };
  }, [conversations]);
  return now;
}

/** When work the conversation started last finished. */
const workEnded = (c: ConversationSummary | undefined): string | undefined => c?.work?.flatMap((w) => (w.stand === 'done' ? [w.at] : [])).sort().at(-1);

/** Whether the person has not seen what moved in the conversation since they last looked. */
export function needsVisit(c: ConversationSummary): boolean {
  if (!c.visitedAt) return true;
  const seen = Date.parse(c.visitedAt);
  return [c.endedAt, c.stateAt, workEnded(c)].some((t) => t !== undefined && Date.parse(t) > seen);
}

export function useVisitTracking(open: ConversationSummary | undefined): void {
  const client = useQueryClient();
  const held = useRef(open);
  held.current = open;
  const id = open?.id;
  // Only opening it, a turn's end, the end of work it started, or a new state is a look; a person who marks it unread keeps it so.
  const moved = `${open?.endedAt ?? ''}|${open?.stateAt ?? ''}|${workEnded(open) ?? ''}`;
  useEffect(() => {
    if (!id) return;
    const mark = () => {
      const c = held.current;
      if (document.visibilityState !== 'visible' || !c || c.id !== id || !needsVisit(c)) return;
      const now = new Date().toISOString();
      client.setQueryData<ConversationList>(LIST_KEY, (list) => (list ? { ...list, conversations: list.conversations.map((x) => (x.id === id ? applyChange(x, { visited: 'now' }, now) : x)) } : list));
      void changeConversation(id, { visited: 'now' }).catch(() => client.invalidateQueries({ queryKey: LIST_KEY }));
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [client, id, moved]);
}
