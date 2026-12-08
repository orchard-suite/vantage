// upstream: t3code timeline.messages@3a9e9d0d643526c50a35f3b52dd281cdcfdf3070
/**
 * The conversation as its rows, in the order things happened: what the
 * person said, what Sprout answered, what it did on the way, and the lines
 * that say what it is doing now. A finished turn folds behind one row, and
 * the reader opens the folds they want; a fold they open stays where it
 * is on the page. The view follows the newest text while the reader is at
 * the end, frames a turn they just sent near the top, and opens a
 * conversation where they left it, with what they had opened.
 */
import { memo, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import type { Conversation } from '../state/conversation.ts';
import type { PendingSend } from '../thread/chat-view.logic.ts';
import { cn } from '../ui/cn.ts';
import { SharedTooltipProvider } from '../ui/shared-tooltip.tsx';
import { FailureRow, WorkingRow } from './activity-rows.tsx';
import { AssistantMessageRow } from './assistant-message-row.tsx';
import { ContextCompactionRow } from './compaction-row.tsx';
import { FreshSessionRow, ResumedRow, TurnMovedRow } from './lifecycle-rows.tsx';
import { SecretAskCtx, type OnSecret } from './secret-request-card.tsx';
import { HeldActCtx, HeldActRow, type OnAct } from './held-act-row.tsx';
import { deriveTimelineRows, keepUnchangedRows, type TimelineRow } from './rows.ts';
import { AskRow } from './ask-rows.tsx';
import { AboutRow } from './about-row.tsx';
import { deriveThreadNow } from './status-line.logic.ts';
import { ThreadNow } from './status-line.tsx';
import { readTimelinePosition } from './timeline-scroll-anchoring.ts';
import { TurnFoldRow } from './turn-fold-row.tsx';
import { timelineRun, TIMELINE_END_PADDING, useTimelineFollow, type TimelineDisclosures, type TimelineFollower } from './use-timeline-follow.ts';
import { UserMessageRow } from './user-message-row.tsx';
import { TimelineMinimap } from './minimap.tsx';
import { TIMELINE_MINIMAP_TARGET_OFFSET } from './minimap.logic.ts';
import { forwardWheelToTimeline } from './minimap-wheel.ts';
import { useTimelineMinimap } from './use-timeline-minimap.ts';
import { LiveWorkEntryTimelineRow, ThinkingTimelineRow, WorkGroupSection, WorkGroupToggleTimelineRow } from './work-group-rows.tsx';
import { createWorkGroupViewState, WorkLogCtx, type WorkGroupViewState, type WorkLogView } from './work-log-context.ts';
import { WorkLogBlock } from './work-log.tsx';

/** What the page around the timeline asks of it: the way back to its end, a frame for a message just sent, and the page keys of the message box. */
export type MessagesTimelineHandle = Pick<TimelineFollower, 'scrollToEnd' | 'anchorNewTurn' | 'onPageScrollKeyDown' | 'onPageScrollKeyUp' | 'onPageScrollRelease'>;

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
  /** Whether to offer the way back to the end: the reader is away from it. */
  readonly onShowScrollToEndChange: (show: boolean) => void;
  /** The person's Send or Cancel on a held act's card; without it the cards only show. */
  readonly onAct?: OnAct | undefined;
  /** Saves or declines the secret Sprout waits on, from its private card. */
  readonly onSecret?: OnSecret | undefined;
  /** What follows the rows at the conversation's end: the messages that wait in the queue. */
  readonly footer?: ReactNode;
}

const NOTHING_OPEN: ReadonlySet<string> = new Set();

/** What the reader opened in one conversation: its folded turns, its groups of steps, and the steps inside them. */
interface Opened {
  readonly conversation: string | null;
  readonly turns: ReadonlySet<string>;
  readonly groups: ReadonlySet<string>;
  readonly workGroupState: WorkGroupViewState;
}

/** A conversation opens with what the reader had opened when they left it. */
function openedIn(conversation: string | null): Opened {
  const left = conversation === null ? undefined : readTimelinePosition(conversation)?.disclosures;
  return { conversation, turns: left?.turns ?? NOTHING_OPEN, groups: left?.workGroups ?? NOTHING_OPEN, workGroupState: left?.workGroupState ?? createWorkGroupViewState() };
}

/** The set with `id` in it if it was not, and out of it if it was. */
function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** The room under a row: rows that belong together sit closer. */
function spacing(row: TimelineRow): string {
  if (row.kind === 'turn-fold' || row.kind === 'working') return 'pb-1.5';
  // The rows of the work log own their trailing space: a group spans several of them.
  if (row.kind === 'work' || row.kind === 'work-live' || row.kind === 'work-toggle') return '';
  if (row.kind === 'ask' || row.kind === 'thinking') return 'pb-2';
  if (row.kind === 'message' && row.role === 'user') return row.groupedWithNext ? 'pb-1' : 'pb-4';
  if (row.kind === 'message' && !row.showMeta) return 'pb-2';
  return 'pb-4';
}

function content(row: TimelineRow, onToggleTurnFold: (turn: string) => void): ReactNode {
  switch (row.kind) {
    case 'message':
      return row.role === 'user' ? <UserMessageRow row={row} /> : <AssistantMessageRow row={row} />;
    case 'work':
      return (
        <WorkLogBlock layout={row.isExpandedToolGroup ? 'group-content' : 'standalone'}>
          <WorkGroupSection row={row} />
        </WorkLogBlock>
      );
    case 'work-live':
      return (
        <WorkLogBlock layout={row.expanded ? 'group-header' : 'standalone'}>
          <LiveWorkEntryTimelineRow row={row} />
        </WorkLogBlock>
      );
    case 'work-toggle':
      return (
        <WorkLogBlock layout={row.expanded ? 'group-header' : 'standalone'}>
          <WorkGroupToggleTimelineRow row={row} />
        </WorkLogBlock>
      );
    case 'ask':
      return <AskRow row={row} />;
    case 'act':
      return <HeldActRow row={row} />;
    case 'turn-fold':
      return <TurnFoldRow row={row} onToggle={onToggleTurnFold} />;
    case 'context-compaction':
      return <ContextCompactionRow row={row} />;
    case 'turn-moved':
      return <TurnMovedRow row={row} />;
    case 'fresh-session':
      return <FreshSessionRow />;
    case 'about':
      return <AboutRow row={row} />;
    case 'resumed':
      return <ResumedRow />;
    case 'working':
      return <WorkingRow row={row} />;
    case 'thinking':
      return <ThinkingTimelineRow row={row} />;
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

export function MessagesTimeline({ ref, conversationId, conversation, pending, loading, endInset, hideEmpty, onShowScrollToEndChange, onAct, onSecret, footer }: MessagesTimelineProps) {
  const [openedBefore, setOpened] = useState<Opened>(() => openedIn(conversationId));
  let opened = openedBefore;
  if (opened.conversation !== conversationId) {
    opened = openedIn(conversationId);
    setOpened(opened);
  }
  const { turns: expandedTurns, groups: expandedWorkGroups, workGroupState } = opened;

  const kept = useRef<ReadonlyMap<string, TimelineRow>>(new Map());
  const rows = useMemo(() => {
    const next = keepUnchangedRows(kept.current, deriveTimelineRows({ conversation, conversationId, pending, expandedTurns, expandedWorkGroups }));
    kept.current = new Map(next.map((row) => [row.id, row]));
    return next;
  }, [conversation, conversationId, pending, expandedTurns, expandedWorkGroups]);
  const now = useMemo(() => deriveThreadNow(conversation), [conversation]);
  const run = useMemo(() => timelineRun(conversation), [conversation]);
  const disclosures = useMemo<TimelineDisclosures>(() => ({ turns: expandedTurns, workGroups: expandedWorkGroups, workGroupState }), [expandedTurns, expandedWorkGroups, workGroupState]);

  const { follower, scroller, column, spacer } = useTimelineFollow({ threadKey: conversationId, hydrated: !loading && conversation !== undefined, working: conversation?.state === 'working', rows, run, endInset, disclosures }, onShowScrollToEndChange);
  useImperativeHandle(ref, () => follower, [follower]);

  const reopen = (change: (was: Opened) => Pick<Opened, 'turns' | 'groups'>): void =>
    setOpened((was) => {
      const here = was.conversation === conversationId ? was : openedIn(conversationId);
      return { ...here, ...change(here) };
    });
  // A fold shows or hides the rows after it. The fold's own row stays under the pointer that pressed it.
  const toggleTurnFold = useStableCallback((turn: string): void => {
    follower.holdRow(`turn-fold:${turn}`);
    reopen((was) => ({ turns: toggled(was.turns, turn), groups: was.groups }));
  });
  // A group of steps opens under the row that names it.
  const toggleWorkGroup = useStableCallback((groupId: string, rowId: string): void => {
    follower.holdRow(rowId);
    reopen((was) => ({ turns: was.turns, groups: toggled(was.groups, groupId) }));
  });
  const minimap = useTimelineMinimap(rows, scroller, column);
  const forwardMinimapWheel = useStableCallback((event: WheelEvent): void => {
    if (scroller.current) forwardWheelToTimeline(event, scroller.current);
  });
  const workLog = useMemo<WorkLogView>(() => ({ state: workGroupState, onToggleWorkGroup: toggleWorkGroup }), [workGroupState, toggleWorkGroup]);

  return (
    <>
      <div ref={scroller} className="absolute inset-0 overflow-y-auto overscroll-contain" data-chat-timeline="true">
        <SharedTooltipProvider>
          <div className="chat-lane">
            <div ref={column} className="mx-auto flex min-h-full w-full max-w-(--chat-content-max-width) flex-col pt-6 font-sans text-m leading-relaxed" style={{ paddingBottom: endInset + TIMELINE_END_PADDING }} role="region" aria-label="Conversation">
              {rows.length === 0 && !hideEmpty ? <p className="m-0 py-10 text-center text-muted">{loading ? 'Loading the conversation.' : 'Nothing has been said here yet.'}</p> : null}
              <HeldActCtx value={onAct ?? null}>
                <SecretAskCtx value={onSecret ?? null}>
                  <WorkLogCtx value={workLog}>
                    {rows.map((row) => (
                      <TimelineRowShell key={row.id} row={row} onToggleTurnFold={toggleTurnFold} />
                    ))}
                  </WorkLogCtx>
                </SecretAskCtx>
              </HeldActCtx>
              <ThreadNow attention={now.attention} work={now.work} line={now.line} limit={now.limit} />
              {footer}
              <div ref={spacer} aria-hidden="true" className="shrink-0" data-timeline-end-space="true" />
            </div>
          </div>
        </SharedTooltipProvider>
      </div>
      <SharedTooltipProvider>
        <TimelineMinimap {...minimap} onWheel={forwardMinimapWheel} onSelect={(item) => follower.jumpToRow(item.id, TIMELINE_MINIMAP_TARGET_OFFSET)} />
      </SharedTooltipProvider>
    </>
  );
}
