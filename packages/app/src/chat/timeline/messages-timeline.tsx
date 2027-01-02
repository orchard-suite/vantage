// upstream: t3code timeline.messages@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * The conversation as its rows, in the order things happened: what the
 * person said, what Sprout answered, what it did on the way, and the lines
 * that say what it is doing now. A finished turn folds behind one row, and
 * the reader opens the folds they want; a fold they open stays where it
 * is on the page. The view follows the newest text while the reader is at
 * the end, frames a turn they just sent near the top, and opens a
 * conversation where they left it, with what they had opened.
 */
import { TurnAsksRow } from './turn-asks-row.tsx';
import { memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import type { Quote } from '../../../../hub/src/sprout/quotes.ts';
import { useQuoteRequest } from '../quote/quote-link.ts';
import { QuoteSelectionToolbar } from '../quote/selection-toolbar.tsx';
import type { QuoteSourceAnchor } from '../quote/text-selection.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { MarkdownFindContext } from '../find/markdown-find-context.ts';
import { useTimelineFind } from '../find/use-timeline-find.ts';
import type { TimelineFind } from '../find/use-thread-find.ts';
import type { Conversation } from '../state/conversation.ts';
import type { PendingSend } from '../thread/chat-view.logic.ts';
import { cn } from '../ui/cn.ts';
import { SharedTooltipProvider } from '../ui/shared-tooltip.tsx';
import { RateCtx, type OnRate } from './rating-controls.tsx';
import { TimelineRewindCtx, type TimelineRewind } from './rewind-controls.tsx';
import { FailureRow, WorkingRow } from './activity-rows.tsx';
import { AssistantMessageRow, AssistantMetaTimelineRow } from './assistant-message-row.tsx';
import { ContextCompactionRow } from './compaction-row.tsx';
import { EventTimelineRow } from './event-row.tsx';
import { SecretAskCtx, type OnSecret } from './secret-request-card.tsx';
import { FormCtx, FormRow, type OnForm } from './form-row.tsx';
import { OfferCtx, OfferRow, type OnOffer } from './offer-row.tsx';
import { HeldActCtx, HeldActRow, TuneCtx, type OnAct, type OnTune } from './held-act-row.tsx';
import { TunedRow } from './tuned-row.tsx';
import { NoteRow } from './note-row.tsx';
import { ToolCardRow, ToolCardStopCtx } from './tool-card-row.tsx';
import { deriveTimelineRows, keepUnchangedRows, type TimelineRow } from './rows.ts';
import { AskRow, ProposedPlanRow } from './ask-rows.tsx';
import { AboutRow } from './about-row.tsx';
import { deriveThreadNow } from './status-line.logic.ts';
import { ThreadNow } from './status-line.tsx';
import { readTimelinePosition } from './timeline-scroll-anchoring.ts';
import { AttemptFoldRow, TurnFoldRow } from './turn-fold-row.tsx';
import { HtmlRenderTimelineRow, SentMessageTimelineRow } from './shown-rows.tsx';
import { MadeChips, MadeRow } from './made-row.tsx';
import { UpdatePill, UpdatesRow } from './updates-row.tsx';
import { NewUpdateCtx, useNewUpdate } from './use-new-update.ts';
import { SourcesLine } from './sources-line.tsx';
import { ChatMessageRow } from './chat-message-row.tsx';
import { CheckedInRow, UpdateFootRow, UpdateRow } from './update-rows.tsx';
import { updateFold, type Asked } from './news-rows.ts';
import { useQuoteReveal } from './use-quote-reveal.ts';
import { useWorkReveal } from './use-work-reveal.ts';
import { timelineRun, TIMELINE_END_PADDING, useTimelineFollow, type TimelineDisclosures, type TimelineFollower } from './use-timeline-follow.ts';
import { UserMessageRow } from './user-message-row.tsx';
import { TimelineMinimap } from './minimap.tsx';
import { TIMELINE_MINIMAP_TARGET_OFFSET } from './minimap.logic.ts';
import { forwardWheelToTimeline } from './minimap-wheel.ts';
import { useTimelineMinimap } from './use-timeline-minimap.ts';
import { LiveWorkEntryTimelineRow, ThinkingTimelineRow, WorkGroupSection, WorkGroupToggleTimelineRow } from './work-group-rows.tsx';
import { createWorkGroupViewState, WorkLogCtx, type WorkGroupViewState, type WorkLogView } from './work-log-context.ts';
import { ViewedImagesTimelineRow } from './viewed-images-row.tsx';
import { WorkLogBlock } from './work-log.tsx';
import { DEFAULT_CHAT_VIEW, type ChatView } from '../../../../hub/src/sprout/chat-view.ts';
import { useAgentName } from '../state/agent-name.ts';

/** What the page around the timeline asks of it: the way back to its end, a frame for a message just sent, and the page keys of the message box. */
export type MessagesTimelineHandle = Pick<TimelineFollower, 'scrollToEnd' | 'anchorNewTurn' | 'jumpToRow' | 'onPageScrollKeyDown' | 'onPageScrollKeyUp' | 'onPageScrollRelease'>;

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
  /** The person's Start on a card that offers work, or their press that puts it away. */
  readonly onOffer?: OnOffer | undefined;
  readonly onForm?: OnForm | undefined;
  readonly onTune?: OnTune | undefined;
  /** Saves or declines the secret Sprout waits on, from its private card. */
  readonly onSecret?: OnSecret | undefined;
  /** Stops the answer under way, from a slow call's live card. */
  readonly onStop?: (() => void) | undefined;
  /** Puts a passage of an answer in the message box as a quote; false when the box cannot take it. */
  readonly onCite?: ((quote: Quote, sourceAnchor: QuoteSourceAnchor) => boolean) | undefined;
  /** Starts a side chat whose unsent words quote the selection; false keeps the selection. */
  readonly onAskInSideChat?: ((quote: Quote) => boolean) | undefined;
  /** Goes back to before a message, or forks after a turn; without it neither button shows. */
  readonly rewind?: TimelineRewind | undefined;
  /** Keeps the person's thumb on an answer; without it no thumb shows. */
  readonly onRate?: OnRate | undefined;
  /** What follows the rows at the conversation's end: the messages that wait in the queue. */
  /** Find in the conversation, while its bar is open. */
  readonly find?: TimelineFind | null;
  readonly footer?: ReactNode;
  /** How many steps show and what a finished turn folds, as the reader chose. */
  readonly view?: ChatView;
  /** The questions put before the person, once they are read. */
  readonly asked?: Asked | undefined;
  /** The hub wakes this conversation with news of its person's work. */
  readonly chief?: boolean;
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
  // The lines of a wake read as one group, and what a line opens sits close under it.
  // Its rule ends with the words, so the room after them is outside the row.
  if (row.last === 'near' && row.under) return 'mb-1.5';
  if (row.last === true) return row.under ? 'mb-5' : 'pb-5';
  if (row.under) return row.kind === 'update-foot' ? 'pb-0.5' : row.kind === 'message' ? 'pb-2' : 'pb-1';
  if (row.kind === 'update' || row.kind === 'updates' || row.kind === 'checked-in') return 'pb-0.5';
  if (row.kind === 'turn-fold' || row.kind === 'working') return 'pb-1.5';
  // The rows of the work log own their trailing space: a group spans several of them.
  if (row.kind === 'work' || row.kind === 'work-live' || row.kind === 'work-toggle') return '';
  if (row.kind === 'viewed-images') return 'pt-1 pb-4';
  if (row.kind === 'ask' || row.kind === 'tool-card' || row.kind === 'thinking' || row.kind === 'attempt-fold' || row.kind === 'sent-message' || row.kind === 'html-render' || row.kind === 'made' || row.kind === 'made-things' || row.kind === 'read' || row.kind === 'turn-asks') return 'pb-2';
  if (row.kind === 'message' && row.role === 'user') return row.groupedWithNext ? 'pb-1' : 'pb-4';
  if (row.kind === 'message' && !row.showMeta) return 'pb-2';
  return 'pb-4';
}

/** Opens or closes a fold: a turn's, or an attempt's. */
type OnToggleFold = (fold: string, rowId: string) => void;

function content(row: TimelineRow, onToggleFold: OnToggleFold, conversationId: string | null): ReactNode {
  switch (row.kind) {
    case 'message':
      return row.role === 'user' ? <UserMessageRow row={row} /> : <AssistantMessageRow row={row} conversationId={conversationId} />;
    case 'assistant-meta':
      return <AssistantMetaTimelineRow row={row} />;
    case 'sent-message':
      return <SentMessageTimelineRow row={row} conversationId={conversationId} />;
    case 'html-render':
      return <HtmlRenderTimelineRow row={row} conversationId={conversationId} />;
    case 'made':
      return <MadeRow row={row} />;
    case 'made-things':
      return <MadeChips things={row.things} />;
    case 'read':
      return <SourcesLine sources={row.sources} />;
    case 'update':
      return <UpdateRow row={row} onToggle={(fold) => onToggleFold(fold, row.id)} />;
    case 'updates':
      return <UpdatesRow row={row} onToggle={(fold) => onToggleFold(fold, row.id)} />;
    case 'chat-message':
      return <ChatMessageRow row={row} />;
    case 'checked-in':
      return <CheckedInRow row={row} onToggle={(fold) => onToggleFold(fold, row.id)} />;
    case 'update-foot':
      return <UpdateFootRow row={row} onToggle={(fold) => onToggleFold(fold, row.id)} />;
    case 'turn-asks':
      return <TurnAsksRow row={row} />;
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
    case 'viewed-images':
      return <ViewedImagesTimelineRow row={row} conversationId={conversationId} />;
    case 'ask':
      return <AskRow row={row} />;
    case 'proposed-plan':
      return <ProposedPlanRow row={row} />;
    case 'act':
      return <HeldActRow row={row} />;
    case 'form':
      return <FormRow row={row} />;
    case 'offer':
      return <OfferRow row={row} />;
    case 'tuned':
      return <TunedRow row={row} />;
    case 'note':
      return <NoteRow row={row} />;
    case 'tool-card':
      return <ToolCardRow row={row} conversationId={conversationId} />;
    case 'turn-fold':
      return <TurnFoldRow row={row} onToggle={(turn) => onToggleFold(turn, row.id)} />;
    case 'attempt-fold':
      return <AttemptFoldRow row={row} onToggle={(attempt) => onToggleFold(attempt, row.id)} />;
    case 'context-compaction':
      return <ContextCompactionRow row={row} />;
    case 'event':
      return <EventTimelineRow row={row} />;
    case 'about':
      return <AboutRow row={row} conversationId={conversationId} />;
    case 'working':
      return <WorkingRow row={row} />;
    case 'thinking':
      return <ThinkingTimelineRow row={row} />;
    case 'failure':
      return <FailureRow row={row} />;
  }
}

const TimelineRowShell = memo(function TimelineRowShell({ row, onToggleFold, conversationId }: { readonly row: TimelineRow; readonly onToggleFold: OnToggleFold; readonly conversationId: string | null }) {
  const message = row.kind === 'message';
  return (
    <div className={cn(spacing(row), row.under && 'ms-3 border-line2 border-s ps-3.5 text-ink2', ((message && row.role === 'assistant') || row.kind === 'assistant-meta') && 'group/assistant')} data-timeline-row-id={row.id} data-timeline-row-kind={row.kind} data-message-id={message ? row.id : undefined} data-message-role={message ? row.role : undefined}>
      {content(row, onToggleFold, conversationId)}
    </div>
  );
});

export function MessagesTimeline({ ref, conversationId, conversation, pending, loading, endInset, hideEmpty, onShowScrollToEndChange, onAct, onOffer, onForm, onTune, onSecret, onStop, onCite, onAskInSideChat, rewind, onRate, footer, find = null, view = DEFAULT_CHAT_VIEW, asked, chief = false }: MessagesTimelineProps) {
  const [openedBefore, setOpened] = useState<Opened>(() => openedIn(conversationId));
  let opened = openedBefore;
  if (opened.conversation !== conversationId) {
    opened = openedIn(conversationId);
    setOpened(opened);
  }
  const { turns: expandedTurns, groups: expandedWorkGroups, workGroupState } = opened;

  const agent = useAgentName();
  const kept = useRef<ReadonlyMap<string, TimelineRow>>(new Map());
  // Find reads every reply, so while its bar is open answers only shows the replies and hides the steps.
  const tools = find !== null && view.tools === 'zen' ? 'hideAll' : view.tools;
  const rows = useMemo(() => {
    const next = keepUnchangedRows(kept.current, deriveTimelineRows({ conversation, conversationId, pending, expandedTurns, expandedWorkGroups, view: { tools, fold: view.fold }, asked, chief, finding: find !== null, agent }));
    kept.current = new Map(next.map((row) => [row.id, row]));
    return next;
  }, [conversation, conversationId, pending, expandedTurns, expandedWorkGroups, tools, view.fold, asked, chief, find !== null, agent]);
  const now = useMemo(() => deriveThreadNow(conversation, agent), [conversation, agent]);
  const run = useMemo(() => timelineRun(conversation), [conversation]);
  const disclosures = useMemo<TimelineDisclosures>(() => ({ turns: expandedTurns, workGroups: expandedWorkGroups, workGroupState }), [expandedTurns, expandedWorkGroups, workGroupState]);

  const [away, setAway] = useState(false);
  const { follower, scroller, column, spacer } = useTimelineFollow({ threadKey: conversationId, hydrated: !loading && conversation !== undefined, working: conversation?.state === 'working', rows, run, endInset, disclosures }, setAway);
  useImperativeHandle(ref, () => follower, [follower]);

  const { fresh, seen } = useNewUpdate({ conversationId, conversation, loading, rows });
  // The pill stands where the way back to the end does, and leads there.
  const pill = away ? fresh : null;
  const offersEnd = away && !pill;
  const showEnd = useStableCallback(onShowScrollToEndChange);
  useEffect(() => showEnd(offersEnd), [offersEnd, showEnd]);

  const reopen = (change: (was: Opened) => Pick<Opened, 'turns' | 'groups'>): void =>
    setOpened((was) => {
      const here = was.conversation === conversationId ? was : openedIn(conversationId);
      return { ...here, ...change(here) };
    });
  // A fold shows or hides the rows after it. The fold's own row stays under the pointer that pressed it.
  const toggleFold = useStableCallback((fold: string, rowId: string): void => {
    follower.holdRow(rowId);
    reopen((was) => ({ turns: toggled(was.turns, fold), groups: was.groups }));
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
  // A quote's link opens the turn its answer folds in, and the line a wake's words fold behind, then shows the quoted words.
  const openTurn = useStableCallback((turn: string): void => {
    const fold = updateFold(turn);
    const around = rows.flatMap((row) => (row.kind === 'updates' && row.folds.includes(fold) ? [row.opens] : []));
    reopen((was) => ({ turns: new Set([...was.turns, turn, fold, ...around]), groups: was.groups }));
  });
  const goToUpdate = (row: string): void => {
    seen();
    if (row.startsWith('updates:')) reopen((was) => ({ turns: new Set([...was.turns, row]), groups: was.groups }));
    follower.jumpToRow(row, TIMELINE_MINIMAP_TARGET_OFFSET);
  };
  const request = useQuoteRequest();
  useQuoteReveal({ request, conversationId, conversation, loading, scroller, openTurn, releaseFollow: follower.releaseFollow });
  useWorkReveal({ conversationId, loading: loading || conversation === undefined, rows, quoted: request !== null, jumpToRow: (id) => follower.jumpToRow(id, TIMELINE_MINIMAP_TARGET_OFFSET) });
  const [viewport, setViewport] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setViewport(scroller.current), [scroller]);
  useTimelineFind(viewport, find, endInset, follower.releaseFollow);
  const workLog = useMemo<WorkLogView>(() => ({ state: workGroupState, onToggleWorkGroup: toggleWorkGroup }), [workGroupState, toggleWorkGroup]);

  return (
    <>
      <div ref={scroller} className="absolute inset-0 overflow-y-auto overscroll-contain outline-none" data-chat-timeline="true" tabIndex={-1} data-workspace-focus-default data-assistant-citation-viewport="true">
        <SharedTooltipProvider>
          <div className="chat-lane">
            <div ref={column} className="mx-auto flex min-h-full w-full max-w-(--chat-content-max-width) flex-col pt-6 font-sans text-m leading-relaxed" style={{ paddingBottom: endInset + TIMELINE_END_PADDING }} role="region" aria-label="Conversation">
              {rows.length === 0 && !hideEmpty ? <p className="m-0 py-10 text-center text-muted">{loading ? 'Loading the conversation.' : 'Nothing has been said here yet.'}</p> : null}
              <MarkdownFindContext value={find !== null}>
              <HeldActCtx value={onAct ?? null}>
                <FormCtx value={onForm ?? null}>
                <OfferCtx value={onOffer ?? null}>
                <TuneCtx value={onTune ?? null}>
                <ToolCardStopCtx value={onStop ?? null}>
                <SecretAskCtx value={onSecret ?? null}>
                  <WorkLogCtx value={workLog}>
                    <TimelineRewindCtx value={rewind ?? null}>
                      <RateCtx value={onRate ?? null}>
                        <NewUpdateCtx value={fresh?.update.id ?? null}>
                          {rows.map((row) => (
                            <TimelineRowShell key={row.id} row={row} onToggleFold={toggleFold} conversationId={conversationId} />
                          ))}
                        </NewUpdateCtx>
                      </RateCtx>
                    </TimelineRewindCtx>
                  </WorkLogCtx>
                </SecretAskCtx>
                </ToolCardStopCtx>
                </TuneCtx>
                </OfferCtx>
                </FormCtx>
              </HeldActCtx>
              </MarkdownFindContext>
              <ThreadNow {...now} />
              {footer}
              <div ref={spacer} aria-hidden="true" className="shrink-0" data-timeline-end-space="true" />
            </div>
          </div>
        </SharedTooltipProvider>
      </div>
      {pill ? <UpdatePill update={pill.update} bottom={endInset + 4} onGo={() => goToUpdate(pill.row)} /> : null}
      <QuoteSelectionToolbar viewport={viewport} onCite={onCite} onAskInSideChat={onAskInSideChat} />
      <SharedTooltipProvider>
        <TimelineMinimap {...minimap} onWheel={forwardMinimapWheel} onSelect={(item) => follower.jumpToRow(item.id, TIMELINE_MINIMAP_TARGET_OFFSET)} />
      </SharedTooltipProvider>
    </>
  );
}
