// upstream: t3code apps/web/src/components/backgroundThreadAnnouncement.ts@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * What a screen reader hears of the conversations a person is not looking
 * at: that one needs them, and how each turn ended, once. A conversation
 * seen for the first time sets a silent baseline, so opening the page never
 * reads out every conversation.
 */
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { runOutcomeText, THREAD_STATUS_TEXT, type RunStatus } from '../announce/thread-activity-announcement.ts';
import { effectiveSnoozed } from '../list/snooze.ts';

export interface BackgroundThreadSnapshot {
  readonly key: string;
  readonly title: string;
  readonly request: 'approval' | 'input' | null;
  readonly requestId: string | null;
  readonly runId: string | null;
  readonly runStatus: RunStatus | null;
  /** The run doing work now, which can be older than a queued run cancelled while it ran. */
  readonly activeRunId: string | null;
  /** A snoozed thread stays hidden until its timer, so it stays quiet too. */
  readonly snoozed: boolean;
}

/**
 * A Sprout conversation as the announcer sees it. Sprout asks one thing at a
 * time, so each wait is its own request, named by when it began, and each
 * ended turn is its own run, named by when it ended.
 */
export function backgroundSnapshot(c: ConversationSummary, now: string): BackgroundThreadSnapshot {
  const ended = c.state === 'done' || c.state === 'failed';
  return {
    key: c.id,
    title: c.title,
    request: c.state === 'waiting' ? 'input' : null,
    requestId: c.state === 'waiting' ? (c.stateAt ?? null) : null,
    runId: ended ? (c.stateAt ?? c.endedAt ?? null) : (c.sentAt ?? null),
    runStatus: c.state === 'done' ? 'completed' : c.state === 'failed' ? 'failed' : c.state === 'working' ? 'running' : 'waiting',
    activeRunId: null,
    snoozed: effectiveSnoozed(c, { now }),
  };
}

interface BackgroundThreadMemoryEntry {
  readonly request: BackgroundThreadSnapshot['request'];
  readonly requestId: string | null;
  /** The last run whose ending is known, so each run's ending is announced once. */
  readonly settledRunId: string | null;
}

export type BackgroundThreadMemory = ReadonlyMap<string, BackgroundThreadMemoryEntry>;

/**
 * Only live environments supply threads. First sightings establish a silent baseline
 * so opening the app or reconnecting does not read out every thread.
 */
export function nextBackgroundThreadAnnouncement(previous: BackgroundThreadMemory, threads: ReadonlyArray<BackgroundThreadSnapshot>, openThreadKey: string | null): { readonly memory: BackgroundThreadMemory; readonly announcement: string | null } {
  const memory = new Map<string, BackgroundThreadMemoryEntry>();
  const announcements: string[] = [];
  for (const thread of threads) {
    const before = previous.get(thread.key);
    const outcome = runOutcomeText(thread.runStatus);
    const settled = outcome !== null || thread.runStatus === 'rolled_back';
    memory.set(thread.key, {
      request: thread.request,
      requestId: thread.requestId,
      settledRunId: settled ? thread.runId : (before?.settledRunId ?? null),
    });
    if (before === undefined || thread.key === openThreadKey || thread.snoozed) continue;
    if (thread.request !== null && (thread.request !== before.request || thread.requestId !== before.requestId)) {
      announcements.push(`${THREAD_STATUS_TEXT[thread.request]}: ${thread.title}`);
    }
    // While another run still works, the latest run's ending (a queued message
    // cancelled before it started) isn't the thread finishing. The shell then
    // only reports the latest run, so the working run's own ending stays quiet.
    const anotherRunWorking = thread.activeRunId !== null && thread.activeRunId !== thread.runId;
    if (outcome !== null && thread.runId !== before.settledRunId && !anotherRunWorking) {
      announcements.push(`${outcome}: ${thread.title}`);
    }
  }
  return {
    memory,
    announcement: announcements.length === 0 ? null : announcements.join('. '),
  };
}
