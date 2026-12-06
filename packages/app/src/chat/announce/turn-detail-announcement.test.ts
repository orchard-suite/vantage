import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import { markdownPlainText } from './markdown-plain-text.ts';
import { nextTurnDetailAnnouncement, turnDetail, type ScreenReaderAnnouncements, type TurnDetailMemory, type TurnDetailSnapshot, type TurnMessage } from './turn-detail-announcement.ts';

const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };
const prompt: EventBody[] = [{ kind: 'sent', id: 'prompt', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const reading = (call: string, address = 'shop/till'): EventBody => ({ kind: 'tool.started', turn: 't1', call, name: 'mcp__vantage__vantage_read', input: { addresses: [address] } });
const answered = (call: string, error = false): EventBody => ({ kind: 'tool.ended', call, output: 'ok', error });
const says = (block: number, words: string): EventBody => ({ kind: 'text', turn: 't1', block, delta: words });
const thinks = (block: number, words: string): EventBody => ({ kind: 'thinking', turn: 't1', block, delta: words });
const ended: EventBody[] = [
  { kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms: 900 },
  { kind: 'state', state: 'done' },
];
const detail = (bodies: readonly EventBody[], knownTailId: string | null = null) => turnDetail(conversationOf(bodies), knownTailId);

describe('turnDetail', () => {
  test.each<{ name: string; entries: readonly EventBody[]; activity: string | null }>([
    { name: 'a running tool call', entries: [...prompt, reading('c1')], activity: 'Reading shop/till' },
    { name: 'a thought, without its words', entries: [...prompt, thinks(0, 'The till goes by the door.')], activity: 'Thinking' },
    { name: 'nothing once Sprout is writing again', entries: [...prompt, reading('c1'), answered('c1'), says(0, 'Here')], activity: null },
    { name: 'nothing for a call that failed', entries: [...prompt, reading('c1'), answered('c1', true)], activity: null },
    { name: 'nothing from the turn before', entries: [{ kind: 'sent', id: 'earlier', text: 'Hello' }, { kind: 'turn.started', turn: 't0', model: 'harbor-large' }, { kind: 'tool.started', turn: 't0', call: 'c0', name: 'mcp__vantage__vantage_read', input: { addresses: ['shop/till'] } }, ...prompt], activity: null },
  ])('names $name', ({ entries, activity }) => {
    expect(detail(entries).activity).toBe(activity);
  });

  test.each<{ name: string; entries: readonly EventBody[]; finished: readonly string[] }>([
    { name: 'a message Sprout kept working after, but not its last', entries: [...prompt, says(0, 'first'), reading('c1'), answered('c1'), says(1, 'last'), ...ended], finished: ['first'] },
    { name: 'a message once the next one starts', entries: [...prompt, says(0, 'first'), thinks(1, 'Now the counter.'), says(2, 'second')], finished: ['first'] },
  ])('counts $name as finished', ({ entries, finished }) => {
    const { messages } = detail(entries);
    expect(messages.filter((spoken) => spoken.finished).map((spoken) => spoken.text)).toEqual([...finished]);
  });

  test('marks messages as fresh after the entry last seen', () => {
    const entries = [...prompt, says(0, 'loaded'), reading('seen'), answered('seen'), says(1, 'new'), reading('c2')];
    expect(detail(entries, 'seen').messages.map((spoken) => spoken.fresh)).toEqual([false, true]);
    // An entry last seen that is gone says nothing is known to be new.
    expect(detail(entries, 'gone').messages.map((spoken) => spoken.fresh)).toEqual([false, false]);
  });

  test('names the newest entry, so the next read knows what it saw', () => {
    expect(detail([...prompt, says(0, 'first'), reading('c1')]).tailId).toBe('c1');
    expect(detail([]).tailId).toBeNull();
  });

  test('cuts a long step label at whole characters', () => {
    const { activity } = detail([...prompt, reading('c1', `shop/${'till'.repeat(60)}`)]);
    expect(activity?.endsWith('…')).toBe(true);
    expect([...(activity ?? '')].length).toBeLessThanOrEqual(121);
  });
});

type Frame = Pick<TurnDetailSnapshot, 'status' | 'activity' | 'messages'>;
const said = (id: string, finished = true, fresh = false): TurnMessage => ({ id, text: id, finished, fresh });
const frame = (activity: string | null, messages: ReadonlyArray<TurnMessage> = [], status: TurnDetailSnapshot['status'] = 'working'): Frame => ({ status, activity, messages });

function speak(level: ScreenReaderAnnouncements, frames: ReadonlyArray<Frame>) {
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

  test.each<{ level: ScreenReaderAnnouncements; spoken: ReadonlyArray<string> }>([
    { level: 'status', spoken: [] },
    { level: 'messages', spoken: ['Sprout: first', 'Sprout: second'] },
    { level: 'everything', spoken: ['Reading shop/till', 'Sprout: first', 'Reading shop/counter', 'Sprout: second'] },
  ])('says each message and step once at the $level level', ({ level, spoken }) => {
    expect(speak(level, turn)).toEqual([...spoken]);
  });

  test('stays silent about what was there when the thread opened', () => {
    expect(speak('everything', [frame('Reading shop/till', [said('first')]), frame('Reading shop/till', [said('first')]), frame('Reading shop/counter', [said('first'), said('second', true, true)])])).toEqual(['Sprout: second', 'Reading shop/counter']);
  });

  test('says nothing of a turn that already ended', () => {
    expect(speak('everything', [frame(null), frame('Reading shop/till', [said('first', true, true)], 'idle')])).toEqual([]);
  });

  test('reads a message as plain words, and cuts a long one', () => {
    const long = { id: 'long', text: `**Bold** and [a link](https://example.com/page). ${'word '.repeat(500)}`, finished: true, fresh: true };
    const [spoken] = speak('messages', [frame(null), frame(null, [long])]);
    expect(spoken?.startsWith('Sprout: Bold and a link. word word')).toBe(true);
    expect(spoken?.endsWith('More in the conversation.')).toBe(true);
  });
});

describe('markdownPlainText', () => {
  test('is the words a person would say', () => {
    expect(markdownPlainText('# The shop\n\nIt has a *till* and a `counter`.\n\n- one\n- two')).toBe('The shop It has a till and a counter. one two');
    expect(markdownPlainText('![The till](https://example.com/till.png)')).toBe('The till');
  });

  test('says a bare link to a conversation as what it is', () => {
    expect(markdownPlainText('See https://hub.example/sprout/c7 for more.', 'https://hub.example')).toBe('See a conversation for more.');
    expect(markdownPlainText('See https://example.com/sprout/c7 for more.', 'https://hub.example')).toBe('See https://example.com/sprout/c7 for more.');
  });
});
