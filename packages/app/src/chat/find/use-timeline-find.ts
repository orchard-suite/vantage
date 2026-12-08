// upstream: t3code thread.find@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * Find inside the timeline, from T3's find navigation: paint the matches,
 * report them to the find that counts them, and bring the selected one into
 * view with room round it, above the message box that lies over the end. A
 * match in a code block that scrolls sideways is scrolled to as well.
 * Opening find stops the view following a running answer.
 */
import { useEffect, useEffectEvent, useRef } from 'react';
import { useThreadFindHighlights, type ThreadFindRange } from './highlights.ts';
import type { ThreadFindMatch } from './thread-find.ts';
import type { TimelineFind } from './use-thread-find.ts';

const FIND_MATCH_VIEW_MARGIN = 96;
const FIND_SCROLL_VIEWPORT_SELECTOR = 'pre, .chat-markdown-table-container [data-slot="scroll-area-viewport"]';

/** The first match whose foot is below the top of the view, as T3's search starts from the viewport. */
function firstInView(container: HTMLElement, ranges: readonly ThreadFindRange[]): number {
  const top = container.getBoundingClientRect().top;
  const index = ranges.findIndex(({ range }) => range.getBoundingClientRect().bottom > top);
  return index === -1 ? 0 : index;
}

/** Scrolls the view, and any sideways scroller round the match, until the match is in view with room round it. */
export function revealRange(range: Range, container: HTMLElement, endInset: number): void {
  for (let sideways = range.startContainer.parentElement?.closest<HTMLElement>(FIND_SCROLL_VIEWPORT_SELECTOR); sideways; sideways = sideways.parentElement?.closest<HTMLElement>(FIND_SCROLL_VIEWPORT_SELECTOR)) {
    const rect = range.getBoundingClientRect();
    const viewport = sideways.getBoundingClientRect();
    if (rect.left < viewport.left) sideways.scrollLeft += rect.left - viewport.left - 16;
    else if (rect.right > viewport.right) sideways.scrollLeft += rect.right - viewport.right + 16;
  }
  const rect = range.getBoundingClientRect();
  const viewport = container.getBoundingClientRect();
  if (rect.height === 0) return;
  const margin = Math.min(FIND_MATCH_VIEW_MARGIN, Math.max(0, (viewport.height - endInset - rect.height) / 2));
  const top = viewport.top + margin;
  const bottom = viewport.bottom - margin - endInset;
  const delta = rect.top < top ? rect.top - top : rect.bottom > bottom ? rect.bottom - bottom : 0;
  if (Math.abs(delta) >= 1) container.scrollTop += delta;
}

export function useTimelineFind(container: HTMLElement | null, find: TimelineFind | null, endInset: number, releaseFollow: () => void): void {
  const ranges = useRef<readonly ThreadFindRange[]>([]);
  const report = useEffectEvent((next: readonly ThreadFindRange[]) => {
    ranges.current = next;
    if (!find || !container) return;
    const matches: ThreadFindMatch[] = next.map(({ rowId, occurrence }) => ({ rowId, occurrence }));
    find.onMatches(matches, firstInView(container, next));
  });
  const reveal = useEffectEvent((range: Range | null) => {
    if (range && container) revealRange(range, container, endInset);
  });

  const open = find !== null;
  useEffect(() => {
    if (open) releaseFollow();
  }, [open, releaseFollow]);

  // Each search or step is answered with the matches as they stand, so the count settles even when they did not change.
  const navigationId = find?.navigationId;
  useEffect(() => {
    if (navigationId !== undefined) report(ranges.current);
  }, [navigationId]);

  useEffect(() => {
    if (!container || !open) return;
    container.setAttribute('data-thread-find-highlights', '');
    return () => container.removeAttribute('data-thread-find-highlights');
  }, [container, open]);

  useThreadFindHighlights({
    container: open ? container : null,
    query: find?.query ?? '',
    activeRowId: find?.active?.rowId ?? null,
    activeOccurrence: find?.active?.occurrence ?? 0,
    onActiveRange: reveal,
    onRanges: report,
  });
}
