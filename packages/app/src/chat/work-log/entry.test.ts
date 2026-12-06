import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import type { EntryOf } from '../state/conversation.ts';
import { conversationOf } from '../testing/stream.ts';
import { resolveToolCall, workEntryOf } from './entry.ts';

describe('which tool a call names', () => {
  test("a tool on the hub's door is a hub tool by its own name", () => {
    expect(resolveToolCall('mcp__vantage__vantage_read', { addresses: ['shop/till'] })).toEqual({ toolName: 'vantage_read', hub: true, input: { addresses: ['shop/till'] } });
  });

  test('a tool called through vantage_tool is that tool, with what it was given', () => {
    expect(resolveToolCall('mcp__vantage__vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'SHOPW-4', hold: 'me' }] } })).toEqual({
      toolName: 'vantage_item',
      hub: true,
      input: { actions: [{ item: 'SHOPW-4', hold: 'me' }] },
    });
    // A call that names no tool stays what it is.
    expect(resolveToolCall('mcp__vantage__vantage_tool', {})).toEqual({ toolName: 'vantage_tool', hub: true, input: {} });
  });

  test('a tool from another server carries where it came from', () => {
    expect(resolveToolCall('mcp__shop-mail__search_messages', { q: 'till' })).toEqual({ toolName: 'search_messages', hub: false, source: { key: 'mcp:shop-mail', name: 'Shop mail' }, input: { q: 'till' } });
  });

  test('a tool with no server is itself', () => {
    expect(resolveToolCall('WebSearch', { query: 'tills' })).toEqual({ toolName: 'WebSearch', hub: false, input: { query: 'tills' } });
  });
});

describe('a row of the conversation as a step', () => {
  const sent: EventBody[] = [{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }];
  const started: EventBody = { kind: 'tool.started', turn: 't1', call: 'c1', name: 'mcp__vantage__vantage_read', input: { addresses: ['shop/till'] } };
  const stepsOf = (bodies: readonly EventBody[]): EntryOf<'thinking' | 'tool'>[] => conversationOf([...sent, ...bodies]).entries.flatMap((entry) => (entry.kind === 'thinking' || entry.kind === 'tool' ? [entry] : []));

  test('a call is running while its turn works, and stopped once the turn ended without its answer', () => {
    const [call] = stepsOf([started]);
    expect(workEntryOf(call!, true, true)).toMatchObject({ id: 'c1', itemType: 'tool', turn: 't1', status: 'inProgress', toolName: 'vantage_read', hub: true });
    expect(workEntryOf(call!, false, true)).toMatchObject({ status: 'stopped' });
  });

  test('an answer finishes the call, and an error fails it', () => {
    const [done] = stepsOf([started, { kind: 'tool.ended', call: 'c1', output: 'The till.', error: false }]);
    expect(workEntryOf(done!, true, true)).toMatchObject({ status: 'completed', output: 'The till.' });
    const [failed] = stepsOf([started, { kind: 'tool.ended', call: 'c1', output: 'No such thing.', error: true }]);
    expect(workEntryOf(failed!, true, true)).toMatchObject({ status: 'failed', output: 'No such thing.' });
  });

  test('a thought is arriving only while it is the last thing in a turn at work', () => {
    const [thought] = stepsOf([{ kind: 'thinking', turn: 't1', block: 0, delta: 'Three parts.' }]);
    expect(workEntryOf(thought!, true, true)).toMatchObject({ itemType: 'reasoning', detail: 'Three parts.', status: 'inProgress' });
    expect(workEntryOf(thought!, true, false)).toMatchObject({ status: 'completed' });
    expect(workEntryOf(thought!, false, true)).toMatchObject({ status: 'completed' });
  });

  test('a step that did not change is the same value on every reading', () => {
    const [call] = stepsOf([started]);
    expect(workEntryOf(call!, true, true)).toBe(workEntryOf(call!, true, false));
    expect(workEntryOf(call!, false, true)).not.toBe(workEntryOf(call!, true, true));
  });
});
