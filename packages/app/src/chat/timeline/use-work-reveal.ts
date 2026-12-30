/**
 * Opens a chat on the card of the work its line in the list spoke of
 * (ORC-0069 point 8): the run that needs the person, or that finished since
 * they last looked. A chat whose line spoke of its own turn, or of work that
 * goes on by itself, opens where the reader left it. T3 Code has no such
 * move: its threads start no other agent's work.
 */
import { useEffect, useRef } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { workSaid } from '../list/status.ts';
import { useConversationList } from '../list/use-list.ts';
import type { TimelineRow } from './rows.ts';

/** The row of the card whose work the chat's line speaks of; none when it speaks of something else. */
export function workRow(rows: readonly TimelineRow[], c: ConversationSummary): string | undefined {
  const work = workSaid(c);
  if (work === undefined || work.stand === 'working' || work.stand === 'waiting') return undefined;
  return rows.find((r) => r.kind === 'offer' && r.entry.settled?.href !== undefined && r.entry.settled.href.endsWith(work.href))?.id;
}

/** Shows that row once for each opening of a conversation, as soon as both the conversation and the list are read. */
export function useWorkReveal({ conversationId, loading, rows, quoted, jumpToRow }: { readonly conversationId: string | null; readonly loading: boolean; readonly rows: readonly TimelineRow[]; /** The address names a quote to show, which comes first. */ readonly quoted: boolean; readonly jumpToRow: (id: string) => void }): void {
  const { conversations } = useConversationList(false);
  // As the list held it when the chat was opened: a look at the chat clears what was new.
  const opened = useRef<{ readonly id: string | null; readonly as: ConversationSummary | undefined; done: boolean }>({ id: null, as: undefined, done: true });
  if (opened.current.id !== conversationId || opened.current.as === undefined) opened.current = { id: conversationId, as: conversations.find((c) => c.id === conversationId), done: false };
  useEffect(() => {
    const at = opened.current;
    if (at.done || loading || rows.length === 0 || at.as === undefined) return;
    at.done = true;
    const row = quoted ? undefined : workRow(rows, at.as);
    if (row !== undefined) jumpToRow(row);
  });
}
