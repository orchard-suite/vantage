// upstream: t3code timeline.messages@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * The conversation as its rows, in the order things happened: what the
 * person said, what Sprout answered, what it did on the way, and the lines
 * that say what it is doing now. A finished turn folds behind one row, and
 * the reader opens the folds they want; a fold they open stays where it
 * is on the page. It keeps the reader at the end while they are there, and
 * says when they are not.
 */
import { memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import type { Conversation } from '../state/conversation.ts';
import { isAtEnd, type PendingSend } from '../thread/chat-view.logic.ts';
import { cn } from '../ui/cn.ts';
import { SharedTooltipProvider } from '../ui/shared-tooltip.tsx';
import { FailureRow, ThinkingRow, WorkingRow } from './activity-rows.tsx';
import { AssistantMessageRow } from './assistant-message-row.tsx';
import { ContextCompactionRow } from './compaction-row.tsx';
import { deriveTimelineRows, keepUnchangedRows, type TimelineRow } from './rows.ts';
import { AskRow, ReasoningRow, WorkRow } from './stand-in-rows.tsx';
import { deriveThreadNow } from './status-line.logic.ts';
import { ThreadNow } from './status-line.tsx';
import { TurnFoldRow } from './turn-fold-row.tsx';
import { UserMessageRow } from './user-message-row.tsx';

export interface MessagesTimelineHandle {
  scrollToEnd(): void;
}

export interface MessagesTimelineProps {
  readonly ref?: Ref<MessagesTimelineHandle>;
  /** The conversation shown; its rows and its open folds start over when this changes. */
  readonly conversationId: string | null;
  readonly conversation: Conversation | undefined;
  /** Sends the hub has not shown yet. */
  readonly pending: readonly PendingSend[];
  /** Whether events the hub holds are still on their way. */
  readonly loading: boolean;
  /** Room to leave under the last row, in pixels: the message box lies over the end. */
  readonly endInset: number;
  /** The new chat draws its own heading in place of the empty words. */
  readonly hideEmpty: boolean;
  readonly onIsAtEndChange: (atEnd: boolean) => void;
}

const NO_TURNS: ReadonlySet<string> = new Set();

/** The room under a row: rows that belong together sit closer. */
function spacing(row: TimelineRow): string {
  if (row.kind === 'turn-fold' || row.kind === 'working') return 'pb-1.5';
  if (row.kind === 'reasoning' || row.kind === 'work' || row.kind === 'ask' || row.kind === 'thinking') return 'pb-2';
  if (row.kind === 'message' && row.role === 'user') return row.groupedWithNext ? 'pb-1' : 'pb-4';
  if (row.kind === 'message' && !row.showMeta) return 'pb-2';
  return 'pb-4';
}

function content(row: TimelineRow, onToggleTurnFold: (turn: string) => void): ReactNode {
  switch (row.kind) {
    case 'message':
      return row.role === 'user' ? <UserMessageRow row={row} /> : <AssistantMessageRow row={row} />;
    case 'reasoning':
      return <ReasoningRow row={row} />;
    case 'work':
      return <WorkRow row={row} />;
    case 'ask':
      return <AskRow row={row} />;
    case 'turn-fold':
      return <TurnFoldRow row={row} onToggle={onToggleTurnFold} />;
    case 'context-compaction':
      return <ContextCompactionRow row={row} />;
    case 'working':
      return <WorkingRow row={row} />;
    case 'thinking':
      return <ThinkingRow />;
    case 'failure':
      return <FailureRow row={row} />;
  }
}

const TimelineRowShell = memo(function TimelineRowShell({ row, onToggleTurnFold }: { readonly row: TimelineRow; readonly onToggleTurnFold: (turn: string) => void }) {
  const message = row.kind === 'message';
  return (
    <div className={cn(spacing(row), message && row.role === 'assistant' && 'group/assistant')} data-timeline-row-id={row.id} data-timeline-row-kind={row.kind} data-message-id={message ? row.id : undefined} data-message-role={message ? row.role : undefined}>
      {content(row, onToggleTurnFold)}
    </div>
  );
});

export function MessagesTimeline({ ref, conversationId, conversation, pending, loading, endInset, hideEmpty, onIsAtEndChange }: MessagesTimelineProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  /** A row to keep where it is on the page across the next draw, and where that was. */
  const held = useRef<{ readonly id: string; readonly top: number } | null>(null);
  const tellAtEnd = useRef(onIsAtEndChange);
  tellAtEnd.current = onIsAtEndChange;
  const [opened, setOpened] = useState<{ readonly conversation: string | null; readonly turns: ReadonlySet<string> }>({ conversation: conversationId, turns: NO_TURNS });
  const expandedTurns = opened.conversation === conversationId ? opened.turns : NO_TURNS;

  const kept = useRef<ReadonlyMap<string, TimelineRow>>(new Map());
  const rows = useMemo(() => {
    const next = keepUnchangedRows(kept.current, deriveTimelineRows({ conversation, pending, expandedTurns }));
    kept.current = new Map(next.map((row) => [row.id, row]));
    return next;
  }, [conversation, pending, expandedTurns]);
  const now = useMemo(() => deriveThreadNow(conversation), [conversation]);

  const setAtEnd = (next: boolean): void => {
    if (atEnd.current === next) return;
    atEnd.current = next;
    tellAtEnd.current(next);
  };
  const toEnd = (): void => {
    const box = scroller.current;
    if (!box) return;
    box.scrollTop = box.scrollHeight;
    setAtEnd(true);
  };
  const rowTop = (id: string): number | undefined => {
    const all = scroller.current?.querySelectorAll<HTMLElement>('[data-timeline-row-id]') ?? [];
    for (const row of all) if (row.dataset['timelineRowId'] === id) return row.getBoundingClientRect().top;
    return undefined;
  };
  useImperativeHandle(ref, () => ({ scrollToEnd: toEnd }));

  // A fold shows or hides the rows after it. The fold's own row stays under the pointer that pressed it.
  const toggleTurnFold = useStableCallback((turn: string): void => {
    const id = `turn-fold:${turn}`;
    const top = rowTop(id);
    // A reader following a turn at work keeps following it.
    if (top !== undefined && !(conversation?.state === 'working' && atEnd.current)) held.current = { id, top };
    setOpened((was) => {
      const turns = new Set(was.conversation === conversationId ? was.turns : NO_TURNS);
      if (!turns.delete(turn)) turns.add(turn);
      return { conversation: conversationId, turns };
    });
  });

  // Another conversation opens at its end.
  useLayoutEffect(() => {
    atEnd.current = true;
    tellAtEnd.current(true);
    toEnd();
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A reader at the end stays there as rows arrive and the message box grows.
  useLayoutEffect(() => {
    const box = scroller.current;
    const hold = held.current;
    held.current = null;
    if (box && hold) {
      const top = rowTop(hold.id);
      if (top !== undefined) box.scrollTop += top - hold.top;
      setAtEnd(isAtEnd(box));
      return;
    }
    if (atEnd.current) toEnd();
  });

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const scrolled = (): void => setAtEnd(isAtEnd(box));
    box.addEventListener('scroll', scrolled, { passive: true });
    return () => box.removeEventListener('scroll', scrolled);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={scroller} className="absolute inset-0 overflow-y-auto overscroll-contain" data-chat-timeline="true">
      <SharedTooltipProvider>
        <div className="chat-lane">
          <div className="mx-auto flex min-h-full w-full max-w-(--chat-content-max-width) flex-col pt-6 font-sans text-m leading-relaxed" style={{ paddingBottom: endInset + 24 }} role="log" aria-label="Conversation">
            {rows.length === 0 && !hideEmpty ? <p className="m-0 py-10 text-center text-muted">{loading ? 'Loading the conversation.' : 'Nothing has been said here yet.'}</p> : null}
            {rows.map((row) => (
              <TimelineRowShell key={row.id} row={row} onToggleTurnFold={toggleTurnFold} />
            ))}
            <ThreadNow attention={now.attention} work={now.work} />
          </div>
        </div>
      </SharedTooltipProvider>
    </div>
  );
}
