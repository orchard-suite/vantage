import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import { deriveTimelineRows, keepUnchangedRows, LIVE_ACTIVITY_ROW_ID, type TimelineRow } from './rows.ts';
import { shouldFollowWorkGroupAppend, workGroupId } from './work-rows.ts';

const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };
const sent = (id: string, words: string): EventBody[] => [{ kind: 'sent', id, text: words }, { kind: 'turn.started', turn: `t${id.slice(1)}`, model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const ended = (turn: string, outcome: 'done' | 'stopped' = 'done'): EventBody[] => [
  { kind: 'turn.ended', turn, outcome, model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms: 9_000 },
  { kind: 'state', state: 'done' },
];
const text = (turn: string, block: number, delta: string): EventBody => ({ kind: 'text', turn, block, delta });
const thought = (turn: string, block: number, delta: string): EventBody => ({ kind: 'thinking', turn, block, delta });
const started = (turn: string, call: string, address = 'shop/till'): EventBody => ({ kind: 'tool.started', turn, call, name: 'mcp__vantage__vantage_read', input: { addresses: [address] } });
const finished = (call: string, error = false): EventBody => ({ kind: 'tool.ended', call, output: error ? 'No such thing.' : 'ok', error });
const tool = (turn: string, call: string, error = false): EventBody[] => [started(turn, call), finished(call, error)];

interface Opened {
  readonly turns?: readonly string[];
  readonly groups?: readonly string[];
}
const rowsOf = (bodies: readonly EventBody[], { turns = [], groups = [] }: Opened = {}): TimelineRow[] =>
  deriveTimelineRows({ conversation: conversationOf(bodies), expandedTurns: new Set(turns), expandedWorkGroups: new Set(groups) });
const ids = (rows: readonly TimelineRow[]): string[] => rows.map((row) => row.id);

describe('the steps at the end of a turn at work', () => {
  test('keeps an actually running tool in the shared activity row', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), started('t1', 'running'), ...tool('t1', 'edited'), ...tool('t1', 'checked')]);
    expect(rows.map((row) => row.kind)).toEqual(['message', 'working', 'work-live']);
    expect(rows.some((row) => row.kind === 'thinking')).toBe(false);
    expect(rows.find((row) => row.kind === 'work-live')).toMatchObject({ entry: { id: 'running' }, active: true, groupedEntries: [{ id: 'running' }, { id: 'edited' }, { id: 'checked' }] });
  });

  test('reuses one activity row for initial thinking and the latest tool', () => {
    const asked = sent('m1', 'Draw the shop');
    const initialRows = rowsOf(asked);
    const runningRows = rowsOf([...asked, started('t1', 'latest')]);
    const completedRows = rowsOf([...asked, ...tool('t1', 'latest')]);
    const failed = [...asked, ...tool('t1', 'latest', true)];
    const failedRows = rowsOf(failed);

    expect(initialRows.find((row) => row.id === LIVE_ACTIVITY_ROW_ID)).toMatchObject({ kind: 'thinking' });
    expect(runningRows.find((row) => row.id === LIVE_ACTIVITY_ROW_ID)).toMatchObject({ kind: 'work-live', active: true });
    expect(completedRows.find((row) => row.id === LIVE_ACTIVITY_ROW_ID)).toMatchObject({ kind: 'work-live', active: true });
    expect(failedRows.some((row) => row.kind === 'work-live')).toBe(false);
    const failedThinkingRow = failedRows.at(-1);
    expect(failedThinkingRow).toMatchObject({ kind: 'thinking', id: LIVE_ACTIVITY_ROW_ID, expanded: false });
    const failedGroupId = failedThinkingRow?.kind === 'thinking' ? failedThinkingRow.groupId : undefined;
    expect(failedGroupId).toBe(workGroupId('latest'));

    const expandedFailedRows = rowsOf(failed, { groups: [failedGroupId!] });
    expect(expandedFailedRows.slice(-2)).toMatchObject([
      { kind: 'thinking', id: LIVE_ACTIVITY_ROW_ID, expanded: true },
      { kind: 'work', isExpandedToolGroup: true, groupedEntries: [{ id: 'latest' }] },
    ]);
    for (const rows of [initialRows, runningRows, completedRows, failedRows]) expect(rows.filter((row) => row.id === LIVE_ACTIVITY_ROW_ID)).toHaveLength(1);
  });

  test('the live row names the newest step, under the newest thought, and opens to every step', () => {
    const bodies = [...sent('m1', 'Draw the shop'), thought('t1', 0, '**Placing the till**\n\nBy the door.'), ...tool('t1', 'c1'), started('t1', 'c2', 'shop/counter')];
    const rows = rowsOf(bodies);
    expect(ids(rows)).toEqual(['m1', 'working-indicator-row', LIVE_ACTIVITY_ROW_ID]);
    expect(rows.at(-1)).toMatchObject({ kind: 'work-live', entry: { id: 'c2', status: 'inProgress' }, thought: { id: 't1:0' }, groupId: workGroupId('t1:0'), expanded: false });

    const open = rowsOf(bodies, { groups: [workGroupId('t1:0')] });
    expect(open.slice(-2)).toMatchObject([
      { kind: 'work-live', id: LIVE_ACTIVITY_ROW_ID, expanded: true },
      { kind: 'work', id: `${workGroupId('t1:0')}:details`, isExpandedToolGroup: true, groupedEntries: [{ id: 't1:0' }, { id: 'c1' }, { id: 'c2' }] },
    ]);
  });

  test('a thought with no words yet is not a step: Sprout is thinking', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), thought('t1', 0, '')]);
    expect(rows.at(-1)).toMatchObject({ kind: 'thinking', id: LIVE_ACTIVITY_ROW_ID });
    expect(rows.some((row) => row.kind === 'work-live' || row.kind === 'work')).toBe(false);
  });

  test('steps before an answer that is arriving are settled, and only the ones after it are live', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), ...tool('t1', 'c1'), ...tool('t1', 'c2'), text('t1', 0, 'Reading on.'), started('t1', 'c3')]);
    expect(ids(rows)).toEqual(['m1', 'working-indicator-row', 'work-toggle:c1', 't1:0', LIVE_ACTIVITY_ROW_ID]);
    expect(rows.at(-1)).toMatchObject({ kind: 'work-live', groupedEntries: [{ id: 'c3' }] });
  });
});

describe('a settled run of steps', () => {
  const turn = [...sent('m1', 'Draw the shop'), text('t1', 0, 'Looking around first.'), thought('t1', 1, 'Three parts.'), ...tool('t1', 'c1'), started('t1', 'c2', 'shop/counter'), finished('c2', true), text('t1', 2, 'Done.'), ...ended('t1')];

  test('is one line that sums it up, marks a newest step that failed, and opens to every step', () => {
    const rows = rowsOf(turn, { turns: ['t1'] });
    expect(ids(rows)).toEqual(['m1', 'turn-fold:t1', 't1:0', 'work-toggle:t1:1', 't1:2']);
    expect(rows[3]).toMatchObject({ kind: 'work-toggle', groupId: workGroupId('t1:1'), hiddenCount: 3, expanded: false, summary: 'Read 2 things', summaryKind: 'read', hasFailure: true });

    const open = rowsOf(turn, { turns: ['t1'], groups: [workGroupId('t1:1')] });
    expect(ids(open)).toEqual(['m1', 'turn-fold:t1', 't1:0', 'work-toggle:t1:1', `${workGroupId('t1:1')}:details`, 't1:2']);
    expect(open[3]).toMatchObject({ expanded: true });
    expect(open[4]).toMatchObject({ kind: 'work', isExpandedToolGroup: true, groupedEntries: [{ id: 't1:1', itemType: 'reasoning' }, { id: 'c1', status: 'completed' }, { id: 'c2', status: 'failed' }] });
  });

  test('one step alone is its own row', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), ...tool('t1', 'c1'), text('t1', 0, 'Done.'), ...ended('t1')], { turns: ['t1'] });
    expect(rows[2]).toMatchObject({ kind: 'work', id: 'c1', isExpandedToolGroup: false, groupedEntries: [{ id: 'c1' }] });
  });

  test('a call that never answered reads as stopped once its turn ended', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), started('t1', 'c1'), ...ended('t1', 'stopped')]);
    expect(rows.at(-1)).toMatchObject({ kind: 'work', groupedEntries: [{ id: 'c1', status: 'stopped' }] });
  });

  test('a call still running behind an answer keeps its run live', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), started('t1', 'c1'), ...tool('t1', 'c2'), text('t1', 0, 'Meanwhile.')]);
    expect(rows[2]).toMatchObject({ kind: 'work-live', id: 'work-live:c1', active: true, entry: { id: 'c1' }, groupedEntries: [{ id: 'c1' }, { id: 'c2' }] });
  });

  test('each turn groups its own steps', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), ...tool('t1', 'c1'), ...ended('t1', 'stopped'), ...sent('m2', 'Again'), ...tool('t2', 'c2'), ...tool('t2', 'c3')], { turns: ['t1'] });
    expect(rows.flatMap((row) => (row.kind === 'work' || row.kind === 'work-live' ? [row.groupedEntries.map((entry) => entry.id)] : []))).toEqual([['c1'], ['c2', 'c3']]);
  });
});

test('a group that says what it said before is the row it was', () => {
  const conversation = conversationOf([...sent('m1', 'Draw the shop'), ...tool('t1', 'c1'), ...tool('t1', 'c2'), text('t1', 0, 'Here ')]);
  const input = { expandedWorkGroups: new Set([workGroupId('c1')]) };
  const before = deriveTimelineRows({ conversation, ...input });
  const after = keepUnchangedRows(new Map(before.map((row) => [row.id, row] as const)), deriveTimelineRows({ conversation: conversationOf([text('t1', 0, 'it is.')], conversation), ...input }));
  expect(ids(after)).toEqual(['m1', 'working-indicator-row', 'work-toggle:c1', `${workGroupId('c1')}:details`, 't1:0']);
  expect(after.map((row, index) => row === before[index])).toEqual([true, true, true, true, false]);
});

describe('shouldFollowWorkGroupAppend', () => {
  const steps = (...names: string[]) => names.map((id) => ({ id }));

  test('follows steps added after the ones it showed, while the reader is at the end', () => {
    expect(shouldFollowWorkGroupAppend(steps('a', 'b'), steps('a', 'b', 'c'), 0)).toBe(true);
    expect(shouldFollowWorkGroupAppend(steps('a', 'b'), steps('a', 'b', 'c'), 40)).toBe(false);
  });

  test('a step that only changed, a first draw, and a different run move nothing', () => {
    expect(shouldFollowWorkGroupAppend(steps('a', 'b'), steps('a', 'b'), 0)).toBe(false);
    expect(shouldFollowWorkGroupAppend([], steps('a'), 0)).toBe(false);
    expect(shouldFollowWorkGroupAppend(steps('a', 'b'), steps('x', 'b', 'c'), 0)).toBe(false);
  });
});

describe('the pictures a turn looked at', () => {
  test('shows images the agent viewed outside their collapsed tool group', () => {
    const viewed = (call: string, images: readonly string[], error = false): EventBody[] => [started('t1', call), { kind: 'tool.ended', call, output: error ? 'No such view.' : 'ok', error, images }];
    const steps = [
      ...sent('m1', 'Show me the dock views'),
      ...viewed('read-dock', ['dock.png']),
      ...tool('t1', 'read-notes'),
      ...viewed('read-missing', ['missing.png'], true),
      ...viewed('read-dock-again', ['dock.png']),
      ...viewed('read-till', ['till.png']),
    ];
    const settled = [...steps, text('t1', 0, 'Here are both views'), ...ended('t1')];
    const viewedImages = (rows: readonly TimelineRow[]) => rows.flatMap((row, index) => (row.kind === 'viewed-images' ? [{ after: rows[index - 1]?.kind, images: row.images }] : []));
    const images = ['dock.png', 'till.png'];

    expect(viewedImages(rowsOf(steps))).toEqual([{ after: 'work-live', images }]);
    // A settled turn's fold keeps hiding its work, images included, until it is opened.
    expect(viewedImages(rowsOf(settled))).toEqual([]);
    expect(viewedImages(rowsOf(settled, { turns: ['t1'] }))).toEqual([{ after: 'work-toggle', images }]);
  });
});
