import { describe, expect, test } from 'bun:test';
import { resolveToolCall, type WorkLogEntryOf, type WorkStatus } from './entry.ts';
import {
  liveWorkEntryLabel,
  summarizeToolGroup,
  workEntryDisplayLabel,
  workEntryIndicatesToolFailure,
} from './presentation.ts';

const step = (id: string, status: WorkStatus) => ({ id, createdAt: '2026-01-05T09:00:00.000Z', turn: 't1', status });
const call = (id: string, name: string, input: unknown = {}, status: WorkStatus = 'completed', output?: string): WorkLogEntryOf<'tool'> => ({
  ...step(id, status),
  itemType: 'tool',
  ...resolveToolCall(name, input),
  ...(output === undefined ? {} : { output }),
});
const read = (id: string, address: string, status: WorkStatus = 'completed') => call(id, 'mcp__vantage__vantage_read', { addresses: [address] }, status);
const patch = (id: string, address: string, status: WorkStatus = 'completed') => call(id, 'mcp__vantage__vantage_patch', { edits: [{ address, old: 'a', new: 'b' }] }, status);

describe('workEntryIndicatesToolFailure', () => {
  test('a call fails when its answer was an error, whatever the answer says', () => {
    expect(workEntryIndicatesToolFailure(call('c1', 'mcp__vantage__vantage_read', {}, 'failed', 'No such thing.'))).toBe(true);
    expect(workEntryIndicatesToolFailure(call('c2', 'mcp__vantage__vantage_find', { query: 'Error: failed' }, 'completed', 'shop/till:12: Error: no such file'))).toBe(false);
    expect(workEntryIndicatesToolFailure(read('c3', 'shop/till', 'stopped'))).toBe(false);
  });

});

describe('the line of a step', () => {
  test('shows a returned error as a failure even in the live activity row', () => {
    const failed = patch('c1', 'shop/till', 'failed');
    expect(liveWorkEntryLabel(failed, true)).toBe('Failed to change shop/till');
    expect(workEntryDisplayLabel(failed)).toBe('Failed to change shop/till');
  });

});

describe('summarizeToolGroup', () => {
  test('counts a thing read in several parts once, as changes do', () => {
    expect(summarizeToolGroup([read('a1', 'shop/till'), read('a2', 'shop/till#lines'), read('b', 'shop/counter')]).summary).toBe('Read 2 things');
    expect(summarizeToolGroup([patch('a1', 'shop/till'), patch('a2', 'shop/till')]).summary).toBe('Changed 1 thing');
    // A call that names nothing is still one thing read.
    expect(summarizeToolGroup([call('a', 'mcp__vantage__vantage_outline'), call('b', 'mcp__vantage__vantage_outline')]).summary).toBe('Read 2 things');
  });

  test('a failed step among the ones it counts is a failure', () => {
    expect(summarizeToolGroup([read('r1', 'shop/till'), patch('p1', 'shop/till', 'failed')]).hasFailure).toBe(true);
    expect(summarizeToolGroup([read('r1', 'shop/till'), patch('p1', 'shop/till')]).hasFailure).toBe(false);
  });

});
