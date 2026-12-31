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

describe('what a call to an app reads as', () => {
  const said = (name: string, input: unknown = {}, status: WorkStatus = 'completed') => workEntryDisplayLabel(call('c', name, input, status));
  const door = (server: string, path: string, method?: string) => said(`mcp__${server}__call`, { path, ...(method ? { method } : {}) });

  test('a call says what it did in plain words, by its name or by its path', () => {
    expect([said('mcp__teams__list_chats'), said('mcp__teams__list_chats', {}, 'inProgress'), said('mcp__teams__list_chats', {}, 'failed'), said('mcp__orrery__get_report'), said('mcp__orrery__search_entities')]).toEqual(['Teams: Listed chats', 'Teams: Listing chats', 'Teams: Failed to list chats', 'Orrery: Read a report', 'Orrery: Searched entities']);
    expect([door('azure-devops', '/shop/_apis/projects'), door('azure-devops', '/shop/till/_apis/wit/wiql', 'POST'), door('defender', '/v1.0/security/runHuntingQuery', 'POST'), door('vantage', '/api/v1/items/SHOPW-4')]).toEqual(['Azure DevOps: Read projects', 'Azure DevOps: Searched work items', 'Defender: Ran a hunting query', 'Read SHOPW-4']);
  });
});

describe('summarizeToolGroup', () => {
  const file = (id: string, name: string, path: string, status: WorkStatus = 'completed') => call(id, name, { file_path: path }, status);
  const teams = (id: string, status: WorkStatus = 'completed') => call(id, 'mcp__teams__list_chats', {}, status);

  test('counts a file worked on twice once', () => {
    expect(summarizeToolGroup([file('a1', 'Edit', 'till.ts'), file('a2', 'Edit', 'till.ts'), file('b', 'Read', 'counter.ts')])).toEqual({ apps: [], summary: 'Changed 1 thing and read 1 thing', failed: false });
  });

  test('names the apps it worked in, and beside them only what it did on its own machine', () => {
    const group = summarizeToolGroup([teams('a'), read('b', 'shop/till'), teams('c'), call('d', 'ToolSearch'), file('e', 'Edit', 'till.ts')]);
    expect([group.apps.map((app) => app.name), group.summary]).toEqual([['Teams', 'Vantage'], 'changed 1 thing']);
    expect(summarizeToolGroup([teams('a'), teams('b')]).summary).toBe('2 steps');
  });

  test('a failure is told only by a run that is that one call', () => {
    expect([[teams('a', 'failed')], [teams('a'), teams('b', 'failed')]].map((run) => summarizeToolGroup(run).failed)).toEqual([true, false]);
  });
});
