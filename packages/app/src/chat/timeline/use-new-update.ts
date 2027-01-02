/**
 * The update that just arrived (VAN-5041 point 15): the line of updates
 * names it for a few seconds, or a pill does while the reader is higher up.
 * What came before the conversation opened is not new, however late its events
 * reach the page. The seconds count from when the page is in sight, so one
 * that came to a hidden tab is seen.
 */
import { createContext, useEffect, useRef, useState } from 'react';
import { isChatNews } from '../../../../hub/src/tracking/wake-words.ts';
import type { Conversation } from '../state/conversation.ts';
import type { TimelineRow } from './rows.ts';
import { newsOf } from './update-fold.ts';

export type NewUpdate = NonNullable<ReturnType<typeof newsOf>>;

/** The id of the update that is new now. */
export const NewUpdateCtx = createContext<string | null>(null);

const NAMED_MS = 6_000;

export function useNewUpdate({ conversationId, conversation, loading, rows }: { readonly conversationId: string | null; readonly conversation: Conversation | undefined; readonly loading: boolean; readonly rows: readonly TimelineRow[] }): { readonly fresh: NewUpdate | null; readonly seen: () => void } {
  const [fresh, setFresh] = useState<(NewUpdate & { readonly in: string | null }) | null>(null);
  const known = useRef<{ readonly in: string | null; readonly since: number; readonly wake?: string }>(undefined);
  const newest = conversation?.entries.findLast((e) => (e.kind === 'message' || e.kind === 'news') && e.news !== undefined && !isChatNews(e.news));
  const wake = newest?.id;
  const at = newest?.at;
  useEffect(() => {
    const was = known.current?.in === conversationId ? known.current : { in: conversationId, since: Date.now() };
    known.current = was;
    if (loading || !wake || !at || was.wake === wake) return;
    known.current = { ...was, wake };
    if (Date.parse(at) < was.since) return;
    const news = newsOf(rows, wake);
    if (news) setFresh({ ...news, in: conversationId });
  }, [conversationId, loading, rows, wake, at]);
  useEffect(() => {
    if (!fresh) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = (): void => {
      if (timer === undefined && document.visibilityState !== 'hidden') timer = setTimeout(() => setFresh(null), NAMED_MS);
    };
    start();
    document.addEventListener('visibilitychange', start);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', start);
    };
  }, [fresh]);
  return { fresh: fresh?.in === conversationId ? fresh : null, seen: () => setFresh(null) };
}
