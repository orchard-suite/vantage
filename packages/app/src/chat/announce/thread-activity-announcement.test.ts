import { describe, expect, test } from 'bun:test';
import { nextThreadAnnouncement, type ThreadActivitySnapshot, type ThreadAnnouncementMemory } from './thread-activity-announcement.ts';

const firstRun = 'run-1';
const secondRun = 'run-2';

const idle = (runId: string | null, runStatus: ThreadActivitySnapshot['runStatus']): ThreadActivitySnapshot => ({ status: 'idle', requestId: null, runId, runStatus });
const busy = (
  status: Exclude<ThreadActivitySnapshot['status'], 'idle'> = 'working',
  runId: string | null = secondRun,
  runStatus: ThreadActivitySnapshot['runStatus'] = 'running',
  requestId: string | null = status === 'working' ? null : 'request-1',
): ThreadActivitySnapshot => ({ status, requestId, runId, runStatus });

function speak(snapshots: ReadonlyArray<ThreadActivitySnapshot>) {
  let memory: ThreadAnnouncementMemory | null = null;
  const spoken: string[] = [];
  for (const snapshot of snapshots) {
    const result = nextThreadAnnouncement(memory, snapshot);
    memory = result.memory;
    if (result.announcement !== null) spoken.push(result.announcement);
  }
  return spoken;
}

describe('nextThreadAnnouncement', () => {
  test('follows a turn from start to finish', () => {
    expect(speak([idle(firstRun, 'completed'), busy(), busy(), idle(secondRun, 'completed')])).toEqual(['Working', 'Done']);
  });

  test('stays silent when a thread opens mid-turn or after one', () => {
    expect(speak([idle(firstRun, 'completed'), idle(firstRun, 'completed')])).toEqual([]);
    expect(speak([busy(), busy()])).toEqual([]);
  });

  test('announces each request once without repeating that work resumed', () => {
    expect(speak([busy(), busy('approval'), busy('approval'), busy(), busy('input'), idle(secondRun, 'completed')])).toEqual(['Needs approval', 'Needs your input', 'Done']);
  });

  test('says how a turn ended: failed, or stopped', () => {
    expect(speak([idle(firstRun, 'completed'), busy(), idle(secondRun, 'failed')])).toEqual(['Working', 'Failed']);
    expect(speak([idle(firstRun, 'completed'), busy(), idle(secondRun, 'interrupted')])).toEqual(['Working', 'Stopped']);
  });
});

