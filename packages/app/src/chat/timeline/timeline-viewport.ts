// upstream: t3code timeline.follow@6026e70dbee666d2fb6d02cf76a5ada79417dd4c
/**
 * The conversation's scroller as one signal: every way a reader moves it
 * (wheel, touch, the scrollbar, the keys, a command) is one navigation, and
 * whether the view keeps the newest text in sight is one small state.
 */
import { createUpwardScrollDetector, isTimelineScrollTarget } from './timeline-scroll-target.ts';

export type TimelineScrollDirection = 'up' | 'down';

/**
 * One user attempt to move the timeline. Gestures come from the viewport's own
 * listeners; "command" is a UI action that is about to move it (the message
 * box's page keys, scroll to end).
 */
export type TimelineNavigation =
  | { readonly source: 'wheel'; readonly direction: TimelineScrollDirection }
  | { readonly source: 'touch'; readonly direction: TimelineScrollDirection | null }
  | { readonly source: 'pointer'; readonly onScrollbar: boolean }
  | { readonly source: 'key'; readonly key: string; readonly direction: TimelineScrollDirection }
  | { readonly source: 'scroll' }
  | { readonly source: 'command'; readonly releasesFollow: boolean };

export interface TimelineViewport {
  readonly scrollNode: HTMLElement;
  /** Every consumer hears the same navigation, in subscription order. */
  readonly subscribe: (listener: (navigation: TimelineNavigation) => void) => () => void;
  readonly navigate: (options: { readonly releasesFollow: boolean }) => void;
  /**
   * Marks our own scrolling (anchoring a turn, restoring a position) so the
   * upward scroll it causes is not read as the user's. Returns the release.
   */
  readonly holdProgrammaticScroll: () => () => void;
  /** Follow announces letting go, so the timeline can remember it is reading history. */
  readonly followReleased: () => void;
  readonly onFollowReleased: (listener: () => void) => () => void;
}

const UP_KEYS = new Set(['PageUp', 'Home', 'ArrowUp']);
const DOWN_KEYS = new Set(['PageDown', 'End', 'ArrowDown', ' ']);
// Wide enough for an overlay scrollbar, which takes no layout space (macOS Firefox).
const SCROLLBAR_HIT_PX = 16;

/** Where a key belongs to what is typed, not to the conversation. */
const EDITABLE_SELECTOR = ['input', 'textarea', 'select', '[contenteditable="true"]', '[contenteditable="plaintext-only"]', '[role="textbox"]'].join(',');
/** Controls where Space and Shift+Space press the control instead of scrolling the conversation. */
const SPACE_ACTIVATED_SELECTOR = ['button', 'summary', 'audio[controls]', 'video[controls]', '[role="application"]', '[role="button"]', '[role="checkbox"]', '[role="menuitem"]', '[role="option"]', '[role="radio"]', '[role="switch"]', '[role="tab"]'].join(',');
// Closed popups can stay mounted; match only open or closing layers.
const FLOATING_LAYER_SELECTOR = [
  '[role="dialog"][aria-modal="true"]',
  '[data-slot="alert-dialog-popup"]:is([data-open],[data-ending-style])',
  '[data-slot="dialog-popup"]:is([data-open],[data-ending-style])',
  '[data-slot="menu-popup"]:is([data-open],[data-ending-style])',
  '[data-slot="popover-popup"]:is([data-open],[data-ending-style])',
  '[data-slot="combobox-popup"]:is([data-open],[data-ending-style])',
].join(',');

function eventPathContainsSelector(event: Event, selector: string): boolean {
  const path = event.composedPath();
  if (path.length === 0 && event.target) path.push(event.target);
  return path.some((target) => target instanceof Element && target.closest(selector));
}

// Streaming can briefly leave the end; re-arm near the content bottom.
const TIMELINE_FOLLOW_REARM_THRESHOLD_PX = 40;

/** Whether a scrolled box shows its end, or near enough to it. */
export function resolveTimelineIsAtEnd(box: { readonly scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight <= TIMELINE_FOLLOW_REARM_THRESHOLD_PX;
}

/**
 * Owns the timeline scroll node's input listeners for as long as the node is
 * mounted, and turns them into one navigation signal.
 */
export function attachTimelineViewport(scrollNode: HTMLElement): TimelineViewport & { readonly dispose: () => void } {
  const listeners = new Set<(navigation: TimelineNavigation) => void>();
  const followReleasedListeners = new Set<() => void>();
  let programmaticHolds = 0;
  const emit = (navigation: TimelineNavigation) => {
    for (const listener of listeners) listener(navigation);
  };
  const handleWheel = (event: WheelEvent) => {
    if (event.ctrlKey || !isTimelineScrollTarget(event.target, scrollNode, event.deltaY, event)) return;
    emit({ source: 'wheel', direction: event.deltaY < 0 ? 'up' : 'down' });
  };
  // A finger that moves down moves the conversation up. A touch inside a box that scrolls
  // itself, or one that swipes sideways, says no way.
  let touchAt: { readonly x: number; readonly y: number } | null = null;
  const touchPoint = (event: TouchEvent) => {
    const touch = event.touches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const handleTouchStart = (event: TouchEvent) => {
    touchAt = touchPoint(event);
  };
  const handleTouchMove = (event: TouchEvent) => {
    const was = touchAt;
    const now = touchPoint(event);
    touchAt = now;
    const deltaY = was && now ? was.y - now.y : 0;
    const deltaX = was && now ? was.x - now.x : 0;
    const direction = deltaY !== 0 && isTimelineScrollTarget(event.target, scrollNode, deltaY, { deltaX, shiftKey: false }) ? (deltaY < 0 ? 'up' : 'down') : null;
    emit({ source: 'touch', direction });
  };
  const handleTouchEnd = () => {
    touchAt = null;
  };
  // Scrollbar drags produce no wheel/touch events. The scroll node's own padding
  // also targets it, so only a press at its trailing edge counts.
  // A text selection dragged past the viewport's edge scrolls it with no wheel, key or touch
  // event, so that scroll counts while the mouse button that started the selection is held.
  let mouseHeld = false;
  const releaseMouse = () => {
    mouseHeld = false;
  };
  const selectingText = () => {
    const selection = document.getSelection();
    return mouseHeld && selection !== null && !selection.isCollapsed && scrollNode.contains(selection.anchorNode);
  };
  const handlePointerDown = (event: PointerEvent) => {
    mouseHeld = event.button === 0 && event.pointerType === 'mouse';
    emit({
      source: 'pointer',
      onScrollbar: event.target === scrollNode && scrollNode.getBoundingClientRect().right - event.clientX <= Math.max(SCROLLBAR_HIT_PX, scrollNode.offsetWidth - scrollNode.clientWidth),
    });
  };
  // Clicking message text can leave DOM focus on body, and keyboard scrolling
  // bypasses wheel and pointer events, so scroll keys are heard page-wide.
  const handleKeyDown = (event: KeyboardEvent) => {
    // Shift+Space pages up, as a browser does.
    const shiftSpace = event.key === ' ' && event.shiftKey;
    const direction = UP_KEYS.has(event.key) || shiftSpace ? 'up' : DOWN_KEYS.has(event.key) ? 'down' : null;
    if (
      direction === null ||
      event.defaultPrevented ||
      !(event.target instanceof Node) ||
      (!scrollNode.contains(event.target) && event.target !== document.body && event.target !== document.documentElement) ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (event.shiftKey && !shiftSpace) ||
      eventPathContainsSelector(event, EDITABLE_SELECTOR) ||
      (event.key === ' ' && eventPathContainsSelector(event, SPACE_ACTIVATED_SELECTOR)) ||
      document.querySelector(FLOATING_LAYER_SELECTOR) ||
      (scrollNode.contains(event.target) && !isTimelineScrollTarget(event.target, scrollNode, direction === 'up' ? -1 : 1))
    ) {
      return;
    }
    emit({ source: 'key', key: event.key, direction });
  };
  // Input inside an embedded frame reaches none of the listeners above, but
  // its scroll still chains out to the timeline.
  const scrolledUp = createUpwardScrollDetector({ top: scrollNode.scrollTop, height: scrollNode.scrollHeight });
  // Only a frame's input reaches the timeline unseen. Any other unexplained upward move is not
  // the reader's: the browser clamps scrollTop when content briefly shrinks.
  const frameHasInput = () => scrollNode.querySelector('iframe:hover') !== null || (document.activeElement instanceof HTMLIFrameElement && scrollNode.contains(document.activeElement));
  const handleScroll = () => {
    if (scrolledUp({ top: scrollNode.scrollTop, height: scrollNode.scrollHeight, programmatic: programmaticHolds > 0 }) && (selectingText() || frameHasInput()) && !resolveTimelineIsAtEnd(scrollNode)) {
      emit({ source: 'scroll' });
    }
  };
  scrollNode.addEventListener('scroll', handleScroll, { passive: true });
  scrollNode.addEventListener('wheel', handleWheel, { passive: true });
  scrollNode.addEventListener('touchstart', handleTouchStart, { passive: true });
  scrollNode.addEventListener('touchmove', handleTouchMove, { passive: true });
  scrollNode.addEventListener('touchend', handleTouchEnd, { passive: true });
  scrollNode.addEventListener('touchcancel', handleTouchEnd, { passive: true });
  scrollNode.addEventListener('pointerdown', handlePointerDown, { passive: true });
  document.addEventListener('keydown', handleKeyDown);
  window.addEventListener('pointerup', releaseMouse, true);
  window.addEventListener('pointercancel', releaseMouse, true);
  return {
    scrollNode,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    navigate: ({ releasesFollow }) => emit({ source: 'command', releasesFollow }),
    holdProgrammaticScroll: () => {
      programmaticHolds += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        programmaticHolds -= 1;
      };
    },
    followReleased: () => {
      for (const listener of followReleasedListeners) listener();
    },
    onFollowReleased: (listener) => {
      followReleasedListeners.add(listener);
      return () => followReleasedListeners.delete(listener);
    },
    dispose: () => {
      listeners.clear();
      followReleasedListeners.clear();
      scrollNode.removeEventListener('scroll', handleScroll);
      scrollNode.removeEventListener('wheel', handleWheel);
      scrollNode.removeEventListener('touchstart', handleTouchStart);
      scrollNode.removeEventListener('touchmove', handleTouchMove);
      scrollNode.removeEventListener('touchend', handleTouchEnd);
      scrollNode.removeEventListener('touchcancel', handleTouchEnd);
      scrollNode.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerup', releaseMouse, true);
      window.removeEventListener('pointercancel', releaseMouse, true);
    },
  };
}

/**
 * Whether a navigation can carry the viewport away from the live edge. A spurious
 * release while pinned never re-arms, so streaming stops following. Downward input
 * counts only outside the end band: streaming growth makes the end flicker out of
 * reach for a frame, and a gesture then must not release follow.
 */
export function navigationReleasesFollow(navigation: TimelineNavigation, viewport: { readonly contentScrollsUp: () => boolean; readonly awayFromEnd: () => boolean }): boolean {
  switch (navigation.source) {
    case 'wheel':
      return navigation.direction === 'up' && viewport.contentScrollsUp();
    case 'key':
      return navigation.direction === 'up' ? viewport.contentScrollsUp() : viewport.awayFromEnd();
    case 'pointer':
      return navigation.onScrollbar ? viewport.contentScrollsUp() : viewport.awayFromEnd();
    case 'touch':
      // A finger that pulls the conversation up lets go at once, as the wheel does: held
      // inside the end band, it would be pulled back to the end on every draw.
      return navigation.direction === 'up' ? viewport.contentScrollsUp() : viewport.awayFromEnd();
    case 'scroll':
      return true;
    case 'command':
      return navigation.releasesFollow;
  }
}

/**
 * Whether the timeline keeps the live end in view. An anchored new turn is
 * following with an anchor present. `atEnd` only matters once released: while
 * following, the view is at its end by definition.
 */
export type TimelineFollow = { readonly mode: 'following' } | { readonly mode: 'released'; readonly atEnd: boolean };

export type TimelineFollowEvent = { readonly type: 'navigated' } | { readonly type: 'followEnd' } | { readonly type: 'reachedEnd' } | { readonly type: 'leftEnd' };

export const FOLLOWING: TimelineFollow = { mode: 'following' };

export function initialTimelineFollow(followEnd: boolean): TimelineFollow {
  return followEnd ? FOLLOWING : { mode: 'released', atEnd: false };
}

export function transitionTimelineFollow(state: TimelineFollow, event: TimelineFollowEvent): TimelineFollow {
  switch (event.type) {
    case 'navigated':
      return state.mode === 'released' ? state : { mode: 'released', atEnd: true };
    case 'followEnd':
      return FOLLOWING;
    case 'reachedEnd':
      // Navigating away while still at the end stays released until the view
      // reports leaving and returning, so a scroll key at the end cannot re-arm.
      return state.mode === 'released' && !state.atEnd ? FOLLOWING : state;
    case 'leftEnd':
      // While following, the view leaves the end band for a frame on every
      // streamed chunk before the follow scroll catches up.
      return state.mode === 'released' && state.atEnd ? { mode: 'released', atEnd: false } : state;
  }
}
