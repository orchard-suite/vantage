// upstream: t3code timeline.follow@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Keeps the conversation at its newest text while the reader follows it,
 * frames a newly sent turn near the top, lets the reader scroll away, and
 * brings them back to where they left a conversation.
 *
 * The scroller is a plain scrolling element. A framed message is held near
 * the top by an element after the last row whose height is the room still
 * missing under it, so "the end" stays one place whether or not a message
 * is framed. That room is measured again on every draw and every change of
 * size, so a framed message keeps its place through the turn's thoughts and
 * tool calls too, until what follows it fills the view.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { observeResize } from '../lib/observe-resize.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { openTurn, type Conversation } from '../state/conversation.ts';
import { resolveWorkGroupScrollAnchor } from '../work-log/scroll-anchor.ts';
import { createPageScrollController, type PageScrollKey } from './page-scroll-controller.ts';
import type { TimelineRow } from './rows.ts';
import { scrollListOf, startTimelinePositionRestore } from './timeline-position-restore.ts';
import { anchoredEndSpace, CHAT_TIMELINE_ANCHOR_OFFSET, observeTimelineRun, readTimelinePosition, rememberTimelinePosition, timelineContentOverflowsViewport, type RememberedTimelinePosition, type TimelineRunObservation } from './timeline-scroll-anchoring.ts';
import { attachTimelineViewport, initialTimelineFollow, navigationReleasesFollow, resolveTimelineIsAtEnd, transitionTimelineFollow, type TimelineFollow, type TimelineFollowEvent, type TimelineNavigation, type TimelineViewport } from './timeline-viewport.ts';

/** The room under the last row, over what lies on the conversation's end. */
export const TIMELINE_END_PADDING = CHAT_TIMELINE_ANCHOR_OFFSET;

// The button back to the end waits this long, so it does not flash while a conversation opens.
const SHOW_SCROLL_TO_END_AFTER_MS = 150;
// A smooth move that never says it arrived is taken as arrived.
const GLIDE_MAX_MS = 700;

export type TimelineDisclosures = NonNullable<RememberedTimelinePosition['disclosures']>;

/** What the timeline shows after one draw. */
export interface TimelineFollowDraw {
  readonly threadKey: string | null;
  /** Whether everything the hub holds of this conversation is drawn. */
  readonly hydrated: boolean;
  /** Whether a turn is at work. */
  readonly working: boolean;
  readonly rows: readonly TimelineRow[];
  /** The turn at work, and the message that began it. */
  readonly run: { readonly id: string; readonly messageId: string | null } | null;
  /** The room the message box takes over the end, in pixels. */
  readonly endInset: number;
  /** What the reader has opened. One object for as long as nothing in it changes. */
  readonly disclosures: TimelineDisclosures;
}

/** The turn at work in a conversation, as the follow reads it. */
export function timelineRun(conversation: Conversation | undefined): TimelineFollowDraw['run'] {
  const open = conversation ? openTurn(conversation) : undefined;
  if (!conversation || !open) return null;
  let messageId: string | null = null;
  for (const entry of conversation.entries) if (entry.kind === 'message') messageId = entry.id;
  return { id: open.id, messageId };
}

export interface TimelineNodes {
  readonly scroller: HTMLElement;
  /** What the scroller scrolls: the rows are in it. */
  readonly column: HTMLElement;
  /** The element after the last row that holds a framed message's room. */
  readonly spacer: HTMLElement;
}

/** One visit to a conversation; another conversation starts a new one from the remembered position. */
interface Visit {
  readonly threadKey: string | null;
  follow: TimelineFollow;
  /** Whether the view was put where the reader left it. */
  positioned: boolean;
  /** Stops a restore that is still settling. */
  restoring: (() => void) | null;
  showScrollToEnd: boolean;
  showTimer: ReturnType<typeof setTimeout> | null;
  /** The row framed near the top, whether it was drawn yet, and the one already moved into place. */
  anchor: string | null;
  anchorSeen: boolean;
  positionedAnchor: string | null;
  /** Stops a smooth move on its way. */
  glide: (() => void) | null;
  observedRun: TimelineRunObservation | null;
  rowIds: ReadonlySet<string> | null;
  /** A row to keep where it is on the page across the next draw, and where that was. */
  held: { readonly id: string; readonly top: number } | null;
  disclosures: TimelineDisclosures | null;
  rememberFrame: number | null;
}

/** Whether two draws show the same thing: a render for some other reason moves nothing. */
const sameDraw = (a: TimelineFollowDraw, b: TimelineFollowDraw): boolean =>
  a.threadKey === b.threadKey && a.hydrated === b.hydrated && a.working === b.working && a.rows === b.rows && a.run?.id === b.run?.id && a.run?.messageId === b.run?.messageId && a.endInset === b.endInset && a.disclosures === b.disclosures;

const prefersReducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The follow behaviour of one mounted timeline, driven by its draws and by
 * what the reader does to its scroller.
 */
export function createTimelineFollower(onShowScrollToEnd: (show: boolean) => void) {
  let nodes: (TimelineNodes & { readonly viewport: TimelineViewport; readonly pageKeys: ReturnType<typeof createPageScrollController> }) | null = null;
  let drawn: TimelineFollowDraw | null = null;
  let visit: Visit | null = null;

  const setShow = (v: Visit, show: boolean): void => {
    if (v.showScrollToEnd === show) return;
    v.showScrollToEnd = show;
    if (visit === v) onShowScrollToEnd(show);
  };
  const cancelShow = (v: Visit): void => {
    if (v.showTimer !== null) clearTimeout(v.showTimer);
    v.showTimer = null;
  };
  const hideScrollToEnd = (v: Visit): void => {
    cancelShow(v);
    setShow(v, false);
  };
  const dispatch = (v: Visit, event: TimelineFollowEvent) => {
    const before = v.follow;
    v.follow = transitionTimelineFollow(before, event);
    return { before, after: v.follow };
  };

  const rowElements = (): HTMLElement[] => (nodes ? Array.from(nodes.column.querySelectorAll<HTMLElement>('[data-timeline-row-id]')) : []);
  const rowElement = (id: string): HTMLElement | null => rowElements().find((row) => row.dataset['timelineRowId'] === id) ?? null;
  /** How far down what the scroller scrolls an element starts. */
  const offsetOf = (element: HTMLElement, scroller: HTMLElement): number => element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  const endOffset = (scroller: HTMLElement): number => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const atEnd = (): boolean => (nodes ? resolveTimelineIsAtEnd(nodes.scroller) : true);
  const contentScrollsUp = (): boolean =>
    nodes !== null &&
    timelineContentOverflowsViewport(
      { contentEnd: drawn && drawn.rows.length > 0 ? offsetOf(nodes.spacer, nodes.scroller) : null, scrollLength: nodes.scroller.clientHeight },
      { composerInset: drawn?.endInset ?? 0, anchorOffset: CHAT_TIMELINE_ANCHOR_OFFSET },
    );

  /** Gives a framed message the room it still lacks under it. */
  const fitEndSpace = (v: Visit): void => {
    if (!nodes) return;
    const { scroller, spacer } = nodes;
    const row = v.anchor === null ? null : rowElement(v.anchor);
    const space = row ? anchoredEndSpace({ anchorTop: offsetOf(row, scroller), contentEnd: offsetOf(spacer, scroller), scrollLength: scroller.clientHeight, endPadding: (drawn?.endInset ?? 0) + TIMELINE_END_PADDING, anchorOffset: CHAT_TIMELINE_ANCHOR_OFFSET }) : 0;
    const height = `${space}px`;
    if (spacer.style.height !== height) spacer.style.height = height;
  };
  const snapToEnd = (): void => {
    if (!nodes) return;
    const top = endOffset(nodes.scroller);
    if (Math.abs(nodes.scroller.scrollTop - top) > 0.5) nodes.scroller.scrollTop = top;
  };
  /** Moves to the end smoothly, and holds off snapping there until it arrives. */
  const glideToEnd = (v: Visit): void => {
    v.glide?.();
    if (!nodes) return;
    const { scroller, viewport } = nodes;
    const top = endOffset(scroller);
    if (Math.abs(top - scroller.scrollTop) < 2 || prefersReducedMotion()) {
      scroller.scrollTop = top;
      return;
    }
    // The move goes up when the framed message sits above the view.
    const release = viewport.holdProgrammaticScroll();
    const stop = (): void => {
      clearTimeout(timer);
      scroller.removeEventListener('scrollend', arrived);
      release();
      v.glide = null;
    };
    const arrived = (): void => {
      stop();
      if (visit !== v || v.follow.mode !== 'following') return;
      fitEndSpace(v);
      snapToEnd();
    };
    const timer = setTimeout(arrived, GLIDE_MAX_MS);
    scroller.addEventListener('scrollend', arrived);
    v.glide = () => {
      stop();
      scroller.scrollTo({ top: scroller.scrollTop, behavior: 'instant' });
    };
    scroller.scrollTo({ top, behavior: 'smooth' });
  };
  const releaseAnchor = (v: Visit): void => {
    v.anchor = null;
    v.anchorSeen = false;
    v.positionedAnchor = null;
    v.glide?.();
  };

  /** Writes down where the reader is, so the conversation opens there again. */
  const remember = (v: Visit): void => {
    if (!nodes || !drawn || visit !== v || v.threadKey === null || v.restoring !== null) return;
    const { scroller } = nodes;
    const rows = rowElements();
    const contentTop = scroller.getBoundingClientRect().top - scroller.scrollTop;
    const topOf = (index: number): number | undefined => {
      const row = rows[index];
      return row ? row.getBoundingClientRect().top - contentTop : undefined;
    };
    const found = resolveWorkGroupScrollAnchor({ data: rows.map((row) => ({ id: row.dataset['timelineRowId'] ?? '' })), scroll: scroller.scrollTop, positionAtIndex: topOf });
    if (!found) return;
    // Above the first row there is only the room over it: that room is kept too.
    const firstTop = topOf(0) ?? 0;
    const offsetWithinRow = scroller.scrollTop < firstTop ? scroller.scrollTop - firstTop : found.offsetWithinRow;
    rememberTimelinePosition(v.threadKey, { ...found, offsetWithinRow, atEnd: resolveTimelineIsAtEnd(scroller), disclosures: drawn.disclosures }, v.follow.mode === 'following');
  };
  const rememberSoon = (v: Visit): void => {
    if (v.rememberFrame !== null) return;
    v.rememberFrame = requestAnimationFrame(() => {
      v.rememberFrame = null;
      remember(v);
    });
  };

  const releaseFollowForNavigation = (v: Visit): void => {
    const { before } = dispatch(v, { type: 'navigated' });
    v.glide?.();
    if (before.mode !== 'following') return;
    nodes?.viewport.followReleased();
    rememberSoon(v);
  };
  const handleNavigation = (navigation: TimelineNavigation): void => {
    const v = visit;
    if (!v || !nodes) return;
    if (navigationReleasesFollow(navigation, { contentScrollsUp, awayFromEnd: () => !atEnd() })) releaseFollowForNavigation(v);
  };
  /** The view reached its end or left it: the reader who comes back to the end follows again. */
  const checkEnd = (v: Visit): void => {
    const isAtEnd = atEnd();
    if (!isAtEnd && v.follow.mode === 'following') return hideScrollToEnd(v);
    const { before, after } = dispatch(v, { type: isAtEnd ? 'reachedEnd' : 'leftEnd' });
    if (after === before) return;
    if (after.mode === 'following') {
      releaseAnchor(v);
      hideScrollToEnd(v);
      fitEndSpace(v);
      snapToEnd();
    } else {
      cancelShow(v);
      v.showTimer = setTimeout(() => {
        v.showTimer = null;
        setShow(v, true);
      }, SHOW_SCROLL_TO_END_AFTER_MS);
    }
  };
  const scrolled = (): void => {
    const v = visit;
    if (!v) return;
    checkEnd(v);
    rememberSoon(v);
  };
  // Rows grow without a draw: a picture loads, code takes its colours.
  const resized = (): void => {
    const v = visit;
    if (!v) return;
    fitEndSpace(v);
    if (v.follow.mode === 'following' && v.glide === null) snapToEnd();
    checkEnd(v);
  };

  const endVisit = (v: Visit): void => {
    cancelShow(v);
    v.glide?.();
    v.restoring?.();
    v.restoring = null;
    if (v.rememberFrame !== null) cancelAnimationFrame(v.rememberFrame);
    v.rememberFrame = null;
  };
  const startVisit = (threadKey: string | null): Visit => {
    if (visit) endVisit(visit);
    const followEnd = threadKey === null || readTimelinePosition(threadKey)?.atEnd !== false;
    const next: Visit = { threadKey, follow: initialTimelineFollow(followEnd), positioned: false, restoring: null, showScrollToEnd: !followEnd, showTimer: null, anchor: null, anchorSeen: false, positionedAnchor: null, glide: null, observedRun: null, rowIds: null, held: null, disclosures: null, rememberFrame: null };
    visit = next;
    if (nodes) nodes.spacer.style.height = '0px';
    onShowScrollToEnd(next.showScrollToEnd);
    return next;
  };
  const restore = (v: Visit): void => {
    if (!nodes) return;
    v.restoring = startTimelinePositionRestore({
      list: scrollListOf(nodes.scroller),
      viewport: nodes.viewport,
      listIdentityKey: v.threadKey,
      rememberedPosition: v.threadKey === null ? undefined : readTimelinePosition(v.threadKey),
      rowElement,
      onPositioned: () => {
        v.restoring = null;
        if (visit !== v) return;
        checkEnd(v);
        // Nothing was written down while the view was being put back.
        rememberSoon(v);
      },
    });
  };

  /** A row that was framed and is gone hands its place to the message that replaced it: a send the hub now shows. */
  const passAnchorOn = (v: Visit, rows: readonly TimelineRow[], ids: ReadonlySet<string>): void => {
    if (v.anchor === null) return;
    if (ids.has(v.anchor)) {
      v.anchorSeen = true;
      return;
    }
    if (!v.anchorSeen) return;
    const before = v.rowIds;
    let heir: string | null = null;
    for (const row of rows) if (row.kind === 'message' && row.role === 'user' && before !== null && !before.has(row.id)) heir = row.id;
    if (heir === null) return releaseAnchor(v);
    if (v.positionedAnchor === v.anchor) v.positionedAnchor = heir;
    v.anchor = heir;
  };

  const scrollToEnd = (animated = false): void => {
    const v = visit;
    if (!v || !nodes) return;
    // Stops a running restore; follow itself is re-armed below.
    nodes.viewport.navigate({ releasesFollow: false });
    dispatch(v, { type: 'followEnd' });
    hideScrollToEnd(v);
    releaseAnchor(v);
    // The framed message's room must be gone before the end is measured.
    fitEndSpace(v);
    if (animated) glideToEnd(v);
    else snapToEnd();
  };

  return {
    /** Takes the mounted timeline's elements; the answer lets go of them. */
    attach(next: TimelineNodes): () => void {
      const viewport = attachTimelineViewport(next.scroller);
      const unsubscribe = viewport.subscribe(handleNavigation);
      const pageKeys = createPageScrollController({
        getContainer: () => next.scroller,
        getScrollPaddingBottomPx: () => drawn?.endInset ?? 0,
        onScrollStart: (key) => {
          // Through the viewport, so a running restore stops too.
          if ((key === 'PageUp' && contentScrollsUp()) || !atEnd()) viewport.navigate({ releasesFollow: true });
        },
      });
      next.scroller.addEventListener('scroll', scrolled, { passive: true });
      const stopResize = observeResize([next.column, next.scroller], resized);
      nodes = { ...next, viewport, pageKeys };
      return () => {
        if (visit) endVisit(visit);
        visit = null;
        unsubscribe();
        pageKeys.dispose();
        viewport.dispose();
        next.scroller.removeEventListener('scroll', scrolled);
        stopResize();
        nodes = null;
      };
    },

    /** Called after every draw, with what was drawn. */
    draw(input: TimelineFollowDraw): void {
      // The scroller re-renders the timeline as it moves (the minimap marks where the reader is).
      // Pulling to the end on such a render would fight the reader's finger.
      const same = drawn !== null && sameDraw(drawn, input) && visit?.threadKey === input.threadKey && visit.held === null;
      drawn = input;
      if (!nodes || same) return;
      const { scroller } = nodes;
      const v = visit !== null && visit.threadKey === input.threadKey ? visit : startVisit(input.threadKey);

      const ids = new Set(input.rows.map((row) => row.id));
      passAnchorOn(v, input.rows, ids);
      v.rowIds = ids;

      // A turn that starts while the reader follows the end frames its message near the top.
      const observed = observeTimelineRun(v.observedRun, { threadKey: input.threadKey, hydrated: input.hydrated, runId: input.run?.id ?? null, queued: false, messageId: input.run?.messageId ?? null });
      v.observedRun = observed.observation;
      if (observed.anchorMessageId !== null && v.follow.mode === 'following' && v.anchor !== observed.anchorMessageId) {
        hideScrollToEnd(v);
        v.anchor = observed.anchorMessageId;
        v.anchorSeen = ids.has(observed.anchorMessageId);
      }
      if (!v.positioned && input.hydrated) {
        v.positioned = true;
        restore(v);
      }

      const hold = v.held;
      v.held = null;
      const heldRow = hold ? rowElement(hold.id) : null;
      if (hold && heldRow) {
        // What a pressed row opened is drawn: the row stays under the pointer.
        scroller.scrollTop += heldRow.getBoundingClientRect().top - hold.top;
        fitEndSpace(v);
        if (v.follow.mode === 'following' && !atEnd()) releaseFollowForNavigation(v);
      } else {
        fitEndSpace(v);
        if (v.follow.mode === 'following' && v.glide === null) {
          if (v.anchor !== null && v.anchorSeen && v.positionedAnchor !== v.anchor) {
            v.positionedAnchor = v.anchor;
            glideToEnd(v);
          } else snapToEnd();
        }
      }
      checkEnd(v);

      // What the reader opened is part of where they were.
      if (v.disclosures !== null && v.disclosures !== input.disclosures) rememberSoon(v);
      v.disclosures = input.disclosures;
    },

    scrollToEnd,
    /** Frames a message the reader just sent near the top, before its turn exists. */
    anchorNewTurn(rowId: string): void {
      const v = visit;
      if (!v) return;
      dispatch(v, { type: 'followEnd' });
      hideScrollToEnd(v);
      if (v.anchor === rowId) return;
      v.anchor = rowId;
      v.anchorSeen = false;
    },
    /** Keeps a row the reader pressed where it is on the page while what it opens is drawn. A reader following a turn at work keeps following it. */
    holdRow(id: string): void {
      const v = visit;
      const row = v ? rowElement(id) : null;
      if (v && row && !(drawn?.working === true && v.follow.mode === 'following')) v.held = { id, top: row.getBoundingClientRect().top };
    },
    /** Puts a row `offset` pixels under the top of the view, as the reader's own move: the view stops following the end. */
    jumpToRow(id: string, offset: number): void {
      const v = visit;
      const row = rowElement(id);
      if (!v || !nodes || !row) return;
      v.glide?.();
      nodes.viewport.navigate({ releasesFollow: true });
      const { scroller } = nodes;
      const top = Math.min(endOffset(scroller), Math.max(0, offsetOf(row, scroller) - offset));
      scroller.scrollTo({ top, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
    },
    /** The reader's own move somewhere else: the view stops following the end, and a glide under way stops. */
    releaseFollow(): void {
      visit?.glide?.();
      nodes?.viewport.navigate({ releasesFollow: true });
    },
    onPageScrollKeyDown: (key: PageScrollKey): void => nodes?.pageKeys.handleKeyDown(key),
    onPageScrollKeyUp: (key: string): void => nodes?.pageKeys.handleKeyUp(key),
    onPageScrollRelease: (): void => nodes?.pageKeys.releaseActiveKey(),
    /** Whether the view keeps the newest text in sight. */
    following: (): boolean => visit?.follow.mode !== 'released',
  };
}

export type TimelineFollower = ReturnType<typeof createTimelineFollower>;

/** The follow behaviour for a timeline's elements; `draw` is what the timeline shows on this draw. */
export function useTimelineFollow(draw: TimelineFollowDraw, onShowScrollToEndChange: (show: boolean) => void): { readonly follower: TimelineFollower; readonly scroller: RefObject<HTMLDivElement | null>; readonly column: RefObject<HTMLDivElement | null>; readonly spacer: RefObject<HTMLDivElement | null> } {
  const tell = useStableCallback(onShowScrollToEndChange);
  const [follower] = useState(() => createTimelineFollower(tell));
  const scroller = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!scroller.current || !column.current || !spacer.current) return;
    return follower.attach({ scroller: scroller.current, column: column.current, spacer: spacer.current });
  }, [follower]);
  // After every draw: rows arrive, the message box grows, a fold opens.
  useLayoutEffect(() => follower.draw(draw));
  return { follower, scroller, column, spacer };
}
