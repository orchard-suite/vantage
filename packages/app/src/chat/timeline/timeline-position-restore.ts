// upstream: t3code timeline.follow@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Brings a conversation the reader opens back to where they left it, or to
 * its end, and holds it there while what it shows settles to its size.
 */
import type { RememberedTimelinePosition } from './timeline-scroll-anchoring.ts';
import type { TimelineViewport } from './timeline-viewport.ts';

/** A scroller as the restore moves it. */
export interface ScrollList {
  readonly getScrollableNode: () => HTMLElement | null;
  readonly scrollToOffset: (input: { readonly offset: number; readonly animated: boolean }) => Promise<void>;
}

/** A plain scrolling element as a list the restore can move. */
export function scrollListOf(node: HTMLElement): ScrollList {
  return {
    getScrollableNode: () => (node.isConnected ? node : null),
    scrollToOffset: async ({ offset }) => {
      node.scrollTop = offset;
    },
  };
}

// A streaming reply moves the end every frame, so the target may never hold
// still. Past this many frames following the end takes over.
const SETTLE_MAX_FRAMES = 60;

/**
 * A row can still change size after it is drawn: its code is coloured, its
 * pictures load. Corrects against the DOM until the viewport holds the
 * target for two layout frames, the frame budget runs out, the caller cancels,
 * or the target disappears.
 */
export function settleListScroll(list: Pick<ScrollList, 'getScrollableNode' | 'scrollToOffset'>, target: (element: HTMLElement) => number | undefined, isCancelled: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    let stableFrames = 0;
    let frames = 0;
    const reconcile = () => {
      if (isCancelled()) return resolve();
      const element = list.getScrollableNode();
      const offset = element ? target(element) : undefined;
      frames += 1;
      if (!element || offset === undefined || frames > SETTLE_MAX_FRAMES) return resolve();
      if (Math.abs(element.scrollTop - offset) > 1) {
        stableFrames = 0;
        void list.scrollToOffset({ offset, animated: false }).then(() => {
          requestAnimationFrame(reconcile);
        });
        return;
      }
      stableFrames += 1;
      if (stableFrames >= 2) resolve();
      else requestAnimationFrame(reconcile);
    };
    requestAnimationFrame(reconcile);
  });
}

export const measuredEndOffset = (element: HTMLElement) => element.scrollHeight - element.clientHeight;

/**
 * Scrolls a newly shown conversation back to where the reader left it, or to
 * its end, and reports it positioned once the saved row settles. Any navigation
 * on the viewport cancels it where it is. Returns the cancel for the
 * operation's owner.
 */
export function startTimelinePositionRestore({
  list,
  viewport,
  listIdentityKey,
  rememberedPosition: position,
  rowElement,
  onPositioned,
}: {
  readonly list: ScrollList;
  readonly viewport: TimelineViewport;
  readonly listIdentityKey: string | null;
  readonly rememberedPosition: RememberedTimelinePosition | undefined;
  /** The drawn row with this id, if it is drawn. */
  readonly rowElement: (rowId: string) => HTMLElement | null;
  readonly onPositioned: (identity: string | null) => void;
}): () => void {
  let cancelled = false;
  const node = viewport.scrollNode;
  // Reading history: follow lets go before the restore claims the viewport.
  if (position?.atEnd === false) viewport.navigate({ releasesFollow: true });
  const releaseScrollHold = viewport.holdProgrammaticScroll();
  const stop = () => {
    cancelled = true;
    releaseScrollHold();
    unsubscribe();
  };
  const unsubscribe = viewport.subscribe(() => {
    if (cancelled) return;
    stop();
    onPositioned(listIdentityKey);
  });
  const finish = () => {
    stop();
    onPositioned(listIdentityKey);
  };
  /** Where the saved row puts the view now, or nothing once that row is gone. */
  const savedRowOffset = (element: HTMLElement): number | undefined => {
    const row = position ? rowElement(position.rowId) : null;
    if (!position || !row) return undefined;
    return Math.max(0, Math.min(element.scrollTop + row.getBoundingClientRect().top - element.getBoundingClientRect().top + position.offsetWithinRow, measuredEndOffset(element)));
  };
  const readingHistory = position?.atEnd === false;
  const target = readingHistory ? savedRowOffset : measuredEndOffset;
  node.scrollTop = target(node) ?? position?.scrollOffset ?? measuredEndOffset(node);
  void settleListScroll(list, target, () => cancelled).then(() => {
    if (!cancelled) finish();
  });
  return stop;
}
