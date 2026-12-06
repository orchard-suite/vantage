import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import { nextThreadAnnouncement, threadActivitySnapshot, type ThreadActivitySnapshot, type ThreadAnnouncementMemory } from './thread-activity-announcement.ts';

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

describe('how a conversation stands, as the announcer reads it', () => {
  const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };
  const asked: EventBody[] = [{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'state', state: 'working' }];
  const ask: EventBody[] = [{ kind: 'ask', turn: 't1', ask: 'a1', body: { kind: 'plan', plan: 'Move the till.' } }, { kind: 'state', state: 'waiting' }];
  const ended = (outcome: 'done' | 'failed' | 'stopped'): EventBody[] => [
    { kind: 'turn.ended', turn: 't1', outcome, model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms: 900 },
    { kind: 'state', state: outcome === 'failed' ? 'failed' : 'done' },
  ];

  test('nothing said yet is idle with no turn', () => {
    expect(threadActivitySnapshot(undefined)).toEqual({ status: 'idle', requestId: null, runId: null, runStatus: null });
    expect(threadActivitySnapshot(conversationOf([]))).toEqual({ status: 'idle', requestId: null, runId: null, runStatus: null });
  });

  test('a turn at work, a question that waits, and each way a turn ends', () => {
    expect(threadActivitySnapshot(conversationOf(asked))).toEqual({ status: 'working', requestId: null, runId: 't1', runStatus: 'running' });
    expect(threadActivitySnapshot(conversationOf([...asked, ...ask]))).toEqual({ status: 'input', requestId: 'a1', runId: 't1', runStatus: 'running' });
    expect(threadActivitySnapshot(conversationOf([...asked, ...ended('done')]))).toMatchObject({ status: 'idle', runStatus: 'completed' });
    expect(threadActivitySnapshot(conversationOf([...asked, ...ended('failed')]))).toMatchObject({ status: 'idle', runStatus: 'failed' });
    expect(threadActivitySnapshot(conversationOf([...asked, ...ended('stopped')]))).toMatchObject({ status: 'idle', runStatus: 'interrupted' });
  });

  test("a turn that leaves an act for the person's Send is heard as Working, Needs approval, then Done once they send it", () => {
    const held: EventBody = { kind: 'act.held', act: 'x1', turn: 't1', tool: 'mail.send', body: { title: 'Sends a message.', to: [], lines: [] } };
    const waits: EventBody[] = [...asked, held, { kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms: 900 }, { kind: 'state', state: 'waiting' }];
    expect(threadActivitySnapshot(conversationOf(waits))).toEqual({ status: 'approval', requestId: 'x1', runId: 't1', runStatus: 'completed' });
    const sent: EventBody[] = [...waits, { kind: 'act.settled', act: 'x1', outcome: 'sent', text: 'Sent.' }, { kind: 'state', state: 'done' }];
    expect(speak([[], asked, [...asked, held], waits, sent].map((bodies) => threadActivitySnapshot(conversationOf(bodies))))).toEqual(['Working', 'Needs approval', 'Done']);
  });

  test('a whole turn is heard as Working, Needs your input, Done', () => {
    const frames = [[], asked, [...asked, ...ask], [...asked, ...ask, ...ended('done')]].map((bodies) => threadActivitySnapshot(conversationOf(bodies)));
    expect(speak(frames)).toEqual(['Working', 'Needs your input', 'Done']);
  });
});
