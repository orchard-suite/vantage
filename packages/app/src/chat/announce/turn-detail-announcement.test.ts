import { describe, expect, test } from 'bun:test';
import type { ChatAloud } from '../../../../hub/src/sprout/chat-view.ts';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import { nextTurnDetailAnnouncement, turnDetail, type TurnDetailMemory, type TurnDetailSnapshot, type TurnMessage } from './turn-detail-announcement.ts';

const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };
const prompt: EventBody[] = [{ kind: 'sent', id: 'prompt', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const reading = (call: string, address = 'shop/till'): EventBody => ({ kind: 'tool.started', turn: 't1', call, name: 'mcp__vantage__vantage_read', input: { addresses: [address] } });
const says = (block: number, words: string): EventBody => ({ kind: 'text', turn: 't1', block, delta: words });
const ended: EventBody[] = [
  { kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms: 900 },
  { kind: 'state', state: 'done' },
];
const detail = (bodies: readonly EventBody[], knownTailId: string | null = null) => turnDetail(conversationOf(bodies), knownTailId);

describe('turnDetail', () => {

  test('cuts a long step label at whole characters', () => {
    const { activity } = detail([...prompt, reading('c1', `shop/${'till'.repeat(60)}`)]);
    expect(activity?.endsWith('…')).toBe(true);
    expect([...(activity ?? '')].length).toBeLessThanOrEqual(121);
  });
});

type Frame = Pick<TurnDetailSnapshot, 'status' | 'activity' | 'messages'>;
const said = (id: string, finished = true, fresh = false): TurnMessage => ({ id, text: id, finished, fresh });
const frame = (activity: string | null, messages: ReadonlyArray<TurnMessage> = [], status: TurnDetailSnapshot['status'] = 'working'): Frame => ({ status, activity, messages });

function speak(level: ChatAloud, frames: ReadonlyArray<Frame>) {
  let memory: TurnDetailMemory | null = null;
  const spoken: string[] = [];
  for (const next of frames) {
    const result = nextTurnDetailAnnouncement(memory, { ...next, level, tailId: null });
    memory = result.memory;
    spoken.push(...result.messages);
    if (result.activity !== null) spoken.push(result.activity);
  }
  return spoken;
}

describe('nextTurnDetailAnnouncement', () => {
  const turn = [frame(null), frame('Reading shop/till', [said('first', false)]), frame('Reading shop/till', [said('first', false)]), frame('Reading shop/counter', [said('first'), said('second', false)]), frame(null, [said('first'), said('second')])];

  test('stays silent about what was there when the thread opened', () => {
    expect(speak('everything', [frame('Reading shop/till', [said('first')]), frame('Reading shop/till', [said('first')]), frame('Reading shop/counter', [said('first'), said('second', true, true)])])).toEqual(['Sprout: second', 'Reading shop/counter']);
  });

  test('says nothing of a turn that already ended', () => {
    expect(speak('everything', [frame(null), frame('Reading shop/till', [said('first', true, true)], 'idle')])).toEqual([]);
  });

});

