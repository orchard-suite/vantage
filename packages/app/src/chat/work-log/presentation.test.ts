import { describe, expect, test } from 'bun:test';
import { resolveToolCall, type WorkLogEntry, type WorkLogEntryOf, type WorkStatus } from './entry.ts';
import {
  buildToolCallExpandedBody,
  liveActivityToolStatus,
  liveWorkEntryLabel,
  normalizeCompactToolLabel,
  summarizeToolGroup,
  toolGroupSummaryKind,
  workEntryDisplayLabel,
  workEntryIndicatesToolFailure,
  workEntryIndicatesToolSuccess,
  workEntryIsVisibleInGroup,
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
const find = (id: string, query: string) => call(id, 'mcp__vantage__vantage_find', { query });
const thought = (id: string, detail: string, status: WorkStatus = 'completed'): WorkLogEntry => ({ ...step(id, status), itemType: 'reasoning', detail });

describe('workEntryIndicatesToolFailure', () => {
  test('a call fails when its answer was an error, whatever the answer says', () => {
    expect(workEntryIndicatesToolFailure(call('c1', 'mcp__vantage__vantage_read', {}, 'failed', 'No such thing.'))).toBe(true);
    expect(workEntryIndicatesToolFailure(call('c2', 'mcp__vantage__vantage_find', { query: 'Error: failed' }, 'completed', 'shop/till:12: Error: no such file'))).toBe(false);
    expect(workEntryIndicatesToolFailure(read('c3', 'shop/till', 'stopped'))).toBe(false);
  });

  test('a thought never fails, and one with no words has nothing to show', () => {
    expect(workEntryIndicatesToolFailure(thought('t1:0', 'That failed with an error.'))).toBe(false);
    expect(workEntryIndicatesToolSuccess(thought('t1:0', 'Done.'))).toBe(true);
    expect(workEntryIsVisibleInGroup(thought('t1:0', '  \n'))).toBe(false);
    expect(workEntryIsVisibleInGroup(thought('t1:0', 'Hm.'))).toBe(true);
    expect(workEntryIsVisibleInGroup(read('c1', 'shop/till', 'inProgress'))).toBe(true);
  });
});

describe('the line of a step', () => {
  test('shows a returned error as a failure even in the live activity row', () => {
    const failed = patch('c1', 'shop/till', 'failed');
    expect(liveWorkEntryLabel(failed, true)).toBe('Failed to change shop/till');
    expect(workEntryDisplayLabel(failed)).toBe('Failed to change shop/till');
  });

  test('the row at work speaks in the present, and a settled row in the past', () => {
    expect(liveActivityToolStatus('completed', true)).toBe('inProgress');
    expect(liveActivityToolStatus('completed', false)).toBe('completed');
    expect(liveActivityToolStatus('inProgress', false)).toBe('inProgress');
    expect(liveActivityToolStatus('failed', true)).toBe('failed');
    expect(liveActivityToolStatus('stopped', true)).toBe('stopped');
    const done = read('c1', 'shop/till');
    expect(liveWorkEntryLabel(done, true)).toBe('Reading shop/till');
    expect(liveWorkEntryLabel(done, false)).toBe('Read shop/till');
    expect(workEntryDisplayLabel(read('c1', 'shop/till', 'inProgress'))).toBe('Reading shop/till');
    expect(workEntryDisplayLabel(read('c1', 'shop/till', 'stopped'))).toBe('Stopped reading shop/till');
  });

  test('a tool from another server reads as its server and its name', () => {
    const search = call('c1', 'mcp__shop-mail__search_messages', { q: 'till' });
    expect(workEntryDisplayLabel(search)).toBe('Shop mail: Search messages');
    expect(liveWorkEntryLabel(search, true)).toBe('Shop mail: Search messages');
    expect(workEntryDisplayLabel(call('c2', 'WebSearch'))).toBe('WebSearch');
    expect(normalizeCompactToolLabel('Search messages completed')).toBe('Search messages');
  });

  test('a thought is its heading or its first sentence, and says so when it has neither yet', () => {
    expect(workEntryDisplayLabel(thought('t1:0', '**Placing the till**\n\nIt goes by the door.'))).toBe('Placing the till');
    expect(workEntryDisplayLabel(thought('t1:0', 'The till goes by the door. Then the counter.'))).toBe('The till goes by the door.');
    expect(workEntryDisplayLabel(thought('t1:0', ''))).toBe('Thought');
    expect(liveWorkEntryLabel(thought('t1:0', '', 'inProgress'), true)).toBe('Thinking');
    expect(liveWorkEntryLabel(thought('t1:0', ''), false)).toBe('Thought');
  });
});

describe('what an opened tool row shows', () => {
  test('what the tool was given, then what it answered', () => {
    const body = buildToolCallExpandedBody(call('c1', 'mcp__vantage__vantage_read', { addresses: ['shop/till'] }, 'completed', 'The till takes cards.\n'), 'Read shop/till');
    expect(body).toBe('vantage_read input\n{\n  "addresses": [\n    "shop/till"\n  ]\n}\n\nThe till takes cards.');
  });

  test('an answer the line already says is not said twice, and nothing to show is nothing', () => {
    const bare = { ...call('c1', 'WebSearch'), input: undefined };
    expect(buildToolCallExpandedBody({ ...bare, output: 'WebSearch' }, 'WebSearch')).toBeNull();
    expect(buildToolCallExpandedBody(bare, 'WebSearch')).toBeNull();
    expect(buildToolCallExpandedBody({ ...bare, output: 'Three tills found.' }, 'WebSearch')).toBe('Three tills found.');
  });
});

describe('summarizeToolGroup', () => {
  test('counts a thing read in several parts once, as changes do', () => {
    expect(summarizeToolGroup([read('a1', 'shop/till'), read('a2', 'shop/till#lines'), read('b', 'shop/counter')]).summary).toBe('Read 2 things');
    expect(summarizeToolGroup([patch('a1', 'shop/till'), patch('a2', 'shop/till')]).summary).toBe('Changed 1 thing');
    // A call that names nothing is still one thing read.
    expect(summarizeToolGroup([call('a', 'mcp__vantage__vantage_outline'), call('b', 'mcp__vantage__vantage_outline')]).summary).toBe('Read 2 things');
  });

  test('only thoughts are thoughts', () => {
    expect(summarizeToolGroup([thought('t1:0', 'Hm.')])).toEqual({ summary: 'Thought', hasFailure: false });
    expect(summarizeToolGroup([thought('t1:0', 'Hm.'), thought('t1:1', 'Right.')]).summary).toBe('Thought (×2)');
    expect(toolGroupSummaryKind([thought('t1:0', 'Hm.')])).toBe('reasoning');
  });

  test('says the two kinds of step that matter most, in the order they happened, a change before a plain tool', () => {
    const steps = [find('s1', 'till'), find('s2', 'counter'), thought('t1:0', 'Found it.'), read('r1', 'shop/till'), patch('p1', 'shop/till'), call('w1', 'WebSearch')];
    expect(summarizeToolGroup(steps)).toEqual({ summary: 'Searched 2 times, changed 1 thing, and performed 2 other actions', hasFailure: false });
    expect(toolGroupSummaryKind(steps)).toBe('mixed');
    expect(summarizeToolGroup([read('r1', 'shop/till'), find('s1', 'till')]).summary).toBe('Read 1 thing and searched 1 time');
    expect(summarizeToolGroup([call('w1', 'WebSearch'), call('w2', 'WebFetch')]).summary).toBe('Used 2 tools');
  });

  test('tools from other servers lead as the integrations used', () => {
    const steps = [read('r1', 'shop/till'), call('m1', 'mcp__shop-mail__search_messages'), call('m2', 'mcp__shop-mail__read_message'), call('k1', 'mcp__calendar__list_events')];
    expect(summarizeToolGroup(steps).summary).toBe('Used Shop mail and Calendar integrations and read 1 thing');
    expect(summarizeToolGroup([call('m1', 'mcp__shop-mail__search_messages')]).summary).toBe('Used Shop mail integration');
  });

  test('a failed step among the ones it counts is a failure', () => {
    expect(summarizeToolGroup([read('r1', 'shop/till'), patch('p1', 'shop/till', 'failed')]).hasFailure).toBe(true);
    expect(summarizeToolGroup([read('r1', 'shop/till'), patch('p1', 'shop/till')]).hasFailure).toBe(false);
  });

  test('a run of one kind is that kind, for its glyph', () => {
    expect(toolGroupSummaryKind([read('r1', 'shop/till'), thought('t1:0', 'Hm.'), read('r2', 'shop/counter')])).toBe('read');
    expect(toolGroupSummaryKind([patch('p1', 'shop/till')])).toBe('edit');
    expect(toolGroupSummaryKind([find('s1', 'till')])).toBe('search');
    expect(toolGroupSummaryKind([call('m1', 'mcp__shop-mail__search_messages')])).toBe('other');
  });
});
