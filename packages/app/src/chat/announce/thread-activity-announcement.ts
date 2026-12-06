// upstream: t3code timeline.announce@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * What a screen reader hears when the open conversation's turn changes
 * state: that Sprout started, that it waits for the person, and how the
 * turn ended. Each is said once.
 */
import type { Conversation } from '../state/conversation.ts';

export type ThreadActivityStatus = 'working' | 'approval' | 'input' | 'idle';

/** How a turn stands. A turn of Sprout's is running, or it ended one of three ways; the rest are states a turn may yet have. */
export type RunStatus = 'queued' | 'preparing' | 'starting' | 'running' | 'waiting' | 'completed' | 'failed' | 'interrupted' | 'cancelled' | 'rolled_back';

export const THREAD_STATUS_TEXT = {
  working: 'Working',
  approval: 'Needs approval',
  input: 'Needs your input',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
} as const;

export interface ThreadActivitySnapshot {
  readonly status: ThreadActivityStatus;
  /** The pending approval or question, when there is one. */
  readonly requestId: string | null;
  readonly runId: string | null;
  readonly runStatus: RunStatus | null;
}

export interface ThreadAnnouncementMemory {
  readonly snapshot: ThreadActivitySnapshot;
  /**
   * The turn under way: the run it belongs to, "unknown" until that run shows
   * up, or null between turns. Its ending is announced once, then it clears.
   */
  readonly turnRunId: string | 'unknown' | null;
  /** The run whose ending is already known, so a stale run is never announced as this turn's. */
  readonly settledRunId: string | null;
  /** The run shown while idle belongs to the last turn, even if it is still settling. */
  readonly idleRunId: string | null;
}

const ACTIVE_RUN_STATUSES: ReadonlySet<RunStatus | null> = new Set<RunStatus>(['preparing', 'starting', 'running', 'waiting']);

const STARTING_RUN_STATUSES: ReadonlySet<RunStatus | null> = new Set<RunStatus>(['queued', 'preparing', 'starting']);

export function runOutcomeText(status: RunStatus | null): string | null {
  switch (status) {
    case 'completed':
      return THREAD_STATUS_TEXT.done;
    case 'failed':
      return THREAD_STATUS_TEXT.failed;
    case 'interrupted':
    case 'cancelled':
      return THREAD_STATUS_TEXT.stopped;
    default:
      return null;
  }
}

const RUN_STATUS_OF_OUTCOME = { done: 'completed', failed: 'failed', stopped: 'interrupted' } as const;

/** How a conversation stands now, as the announcer reads it. */
export function threadActivitySnapshot(conversation: Pick<Conversation, 'state' | 'entries' | 'turns'> | undefined): ThreadActivitySnapshot {
  if (!conversation) return { status: 'idle', requestId: null, runId: null, runStatus: null };
  const turn = conversation.turns[conversation.turns.length - 1];
  const asked = conversation.state === 'waiting' ? conversation.entries.findLast((entry) => entry.kind === 'ask' && entry.answer === undefined) : undefined;
  // An act held for the person's Send is the one thing here a person approves.
  const held = conversation.state === 'waiting' && !asked ? conversation.entries.findLast((entry) => entry.kind === 'act' && entry.settled === undefined) : undefined;
  return {
    status: asked ? 'input' : held ? 'approval' : conversation.state === 'working' || conversation.state === 'waiting' ? 'working' : 'idle',
    requestId: asked?.id ?? held?.id ?? null,
    runId: turn?.id ?? null,
    runStatus: turn === undefined ? null : turn.ended ? RUN_STATUS_OF_OUTCOME[turn.ended.outcome] : 'running',
  };
}

/**
 * Decides what a screen reader hears when the open thread's turn changes state.
 * The first snapshot of a thread is a silent baseline, so opening or switching
 * threads never replays what already happened.
 */
export function nextThreadAnnouncement(previous: ThreadAnnouncementMemory | null, next: ThreadActivitySnapshot): { readonly memory: ThreadAnnouncementMemory; readonly announcement: string | null } {
  const idle = next.status === 'idle';
  // A run still starting up while the thread looks idle (a queued message,
  // a resume) is the next turn's, not a leftover from the last one.
  const idleRunId = idle && !STARTING_RUN_STATUSES.has(next.runStatus) ? next.runId : (previous?.idleRunId ?? null);
  // A run doing new work; the run left over from the last turn doesn't count.
  const newRunId = !idle && ACTIVE_RUN_STATUSES.has(next.runStatus) && next.runId !== idleRunId ? next.runId : null;

  if (previous === null) {
    return {
      memory: {
        snapshot: next,
        turnRunId: idle ? null : (newRunId ?? 'unknown'),
        settledRunId: runOutcomeText(next.runStatus) === null ? null : next.runId,
        idleRunId,
      },
      announcement: null,
    };
  }
  const memory = { ...previous, snapshot: next, idleRunId };
  const { turnRunId } = previous;

  if (!idle) {
    // Sending can look idle for a moment before the server reports the run,
    // so a turn is tied to its run as soon as one appears, and only another
    // run taking over (a queued message starting) is a new turn.
    const turnStarted = turnRunId === null || (newRunId !== null && turnRunId !== 'unknown' && newRunId !== turnRunId);
    const nextTurnRunId = turnStarted || turnRunId === 'unknown' ? (newRunId ?? 'unknown') : turnRunId;
    const announcement =
      next.status === 'approval'
        ? previous.snapshot.status === 'approval' && previous.snapshot.requestId === next.requestId
          ? null
          : THREAD_STATUS_TEXT.approval
        : next.status === 'input'
          ? previous.snapshot.status === 'input' && previous.snapshot.requestId === next.requestId
            ? null
            : THREAD_STATUS_TEXT.input
          : turnStarted
            ? THREAD_STATUS_TEXT.working
            : null;
    return { memory: { ...memory, turnRunId: nextTurnRunId }, announcement };
  }

  // Work can stop a moment before the run settles; the ending waits for the run.
  const outcome = runOutcomeText(next.runStatus);
  if (turnRunId === null) {
    // A run that settled unseen is history too, or the next failed send would claim it.
    const settledRunId = outcome === null ? previous.settledRunId : next.runId;
    return { memory: { ...memory, settledRunId }, announcement: null };
  }
  if (next.runStatus === 'rolled_back') {
    return { memory: { ...memory, turnRunId: null, settledRunId: next.runId }, announcement: null };
  }
  if (outcome === null) return { memory, announcement: null };
  // Work stopped without a new run, e.g. a send that failed; the retry is a new turn.
  if (next.runId === previous.settledRunId) {
    return { memory: { ...memory, turnRunId: null }, announcement: null };
  }
  // The last turn's run settling while this turn waits for its own run is not this turn's ending.
  if (turnRunId === 'unknown' && next.runId === previous.idleRunId) {
    return { memory: { ...memory, settledRunId: next.runId }, announcement: null };
  }
  return {
    memory: { ...memory, turnRunId: null, settledRunId: next.runId },
    announcement: outcome,
  };
}
