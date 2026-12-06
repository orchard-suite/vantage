// upstream: t3code timeline.follow@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * Where the view sits when a turn starts and when a reader comes back: a
 * new turn's message is framed near the top once, and each conversation
 * remembers the row the reader left at.
 */
import type { WorkGroupViewState } from './work-log-context.ts';

export interface TimelineRunObservation {
  readonly threadKey: string | null;
  readonly hydrated: boolean;
  readonly runId: string | null;
}

export function observeTimelineRun(
  previous: TimelineRunObservation | null,
  input: TimelineRunObservation & {
    readonly queued: boolean;
    readonly messageId: string | null;
  },
): { observation: TimelineRunObservation; anchorMessageId: string | null } {
  const observation = {
    threadKey: input.threadKey,
    hydrated: input.hydrated,
    runId: input.queued ? null : input.runId,
  };
  if (previous?.threadKey !== input.threadKey || !previous.hydrated) {
    return { observation, anchorMessageId: null };
  }
  if (!input.hydrated || input.runId === null || input.queued || previous.runId === input.runId || input.messageId === null) {
    return { observation: previous, anchorMessageId: null };
  }
  return { observation, anchorMessageId: input.messageId };
}

// The room over the first row of a conversation, so a framed message sits where a first message does.
export const CHAT_TIMELINE_ANCHOR_OFFSET = 24;

/** The conversation's scroller as measured: where its last row ends, from the top of what it scrolls, and how tall its window is. */
export interface TimelineMeasurement {
  /** Null while no row is drawn. */
  readonly contentEnd: number | null;
  readonly scrollLength: number;
}

/**
 * Whether the rows reach past what the reader can see. The scroller's own
 * height counts the room left for the message box, so this measures from
 * the last row instead. No rows, or a window not yet measured, counts as
 * fitting.
 */
export function timelineContentOverflowsViewport(state: TimelineMeasurement | undefined, input: { readonly composerInset: number; readonly anchorOffset: number }): boolean {
  if (!state || state.contentEnd === null || !Number.isFinite(state.contentEnd)) return false;
  const scrollLength = state.scrollLength;
  if (!Number.isFinite(scrollLength) || scrollLength <= 0) return false;
  const visibleScrollLength = Math.max(0, scrollLength - input.composerInset - input.anchorOffset);
  return state.contentEnd > visibleScrollLength;
}

/**
 * The room to leave under the last row so a framed message can sit near the
 * top of the view while what follows it is still short. It shrinks as the
 * answer grows, and is gone once the answer fills the view.
 */
export function anchoredEndSpace(input: { readonly anchorTop: number; readonly contentEnd: number; readonly scrollLength: number; readonly endPadding: number; readonly anchorOffset: number }): number {
  const space = input.anchorTop - input.anchorOffset + input.scrollLength - (input.contentEnd + input.endPadding);
  return Number.isFinite(space) ? Math.max(0, Math.ceil(space)) : 0;
}

export interface RememberedTimelinePosition {
  readonly rowId: string;
  readonly offsetWithinRow: number;
  readonly scrollOffset: number;
  readonly atEnd: boolean;
  /** What the reader had opened: folded turns, groups of steps, and the steps inside them. */
  readonly disclosures?: {
    readonly turns: ReadonlySet<string>;
    readonly workGroups: ReadonlySet<string>;
    readonly workGroupState: WorkGroupViewState;
  };
}

const rememberedTimelinePositions = new Map<string, RememberedTimelinePosition>();

export function readTimelinePosition(threadKey: string) {
  return rememberedTimelinePositions.get(threadKey);
}

export function rememberTimelinePosition(threadKey: string, position: RememberedTimelinePosition, liveFollowEnabled: boolean) {
  rememberedTimelinePositions.delete(threadKey);
  rememberedTimelinePositions.set(threadKey, {
    ...position,
    atEnd: liveFollowEnabled || position.atEnd,
  });
  if (rememberedTimelinePositions.size > 100) {
    const oldest = rememberedTimelinePositions.keys().next().value;
    if (oldest !== undefined) rememberedTimelinePositions.delete(oldest);
  }
}

/** Forgets where a conversation was left: it is gone. */
export function forgetTimelinePosition(threadKey: string) {
  rememberedTimelinePositions.delete(threadKey);
}
