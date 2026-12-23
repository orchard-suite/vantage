import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import type { PendingSend } from '../thread/chat-view.logic.ts';
import { deriveTimelineRows, keepUnchangedRows, LIVE_ACTIVITY_ROW_ID, WORKING_ROW_ID, type TimelineRow } from './rows.ts';
import type { ChatFold, ChatTools } from '../../../../hub/src/sprout/chat-view.ts';

const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };
const sent = (id: string, text: string): EventBody[] => [{ kind: 'sent', id, text }, { kind: 'turn.started', turn: `t${id.slice(1)}`, model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const ended = (turn: string, ms: number, outcome: 'done' | 'stopped' | 'failed' = 'done', error?: string): EventBody[] => [
  { kind: 'turn.ended', turn, outcome, model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms, ...(error ? { error } : {}) },
  { kind: 'state', state: outcome === 'failed' ? 'failed' : 'done' },
];
const text = (turn: string, block: number, delta: string): EventBody => ({ kind: 'text', turn, block, delta });
const tool = (turn: string, call: string, error = false): EventBody[] => [
  { kind: 'tool.started', turn, call, name: 'vantage_read', input: {} },
  { kind: 'tool.ended', call, output: 'ok', error },
];
const ids = (rows: readonly TimelineRow[]): string[] => rows.map((row) => row.id);
const rowsOf = (bodies: readonly EventBody[], expandedTurns?: ReadonlySet<string>): TimelineRow[] => deriveTimelineRows({ conversation: conversationOf(bodies), ...(expandedTurns ? { expandedTurns } : {}) });
const pendingSend = (key: string, words: string): PendingSend => ({ key, text: words, conversation: 'c1', known: new Set() });

const SUMMARY = 'Moved the till, the counter, and the kitchen onto one row, plus the stock room since it no longer crosses a line, each with a note; the slip printer was already in place, and the context view is now redrawn with the new order.';

describe('the rows of a conversation', () => {
  test('nothing said yet is no rows, and a conversation not read yet is none either', () => {
    expect(deriveTimelineRows({ conversation: undefined })).toEqual([]);
    expect(rowsOf([])).toEqual([]);
  });

  test('a turn at work heads its rows with how long it has worked, and shows what arrives in order', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), { kind: 'thinking', turn: 't1', block: 0, delta: 'Three parts.' }, ...tool('t1', 'c1'), text('t1', 1, 'Here is the ')]);
    // The thought and the call before the answer are one group, folded to a line.
    expect(rows.map((row) => row.kind)).toEqual(['message', 'working', 'work-toggle', 'message']);
    expect(rows[1]).toMatchObject({ id: WORKING_ROW_ID, since: '2026-01-05T09:00:02.000Z' });
    expect(rows[2]).toMatchObject({ id: 'work-toggle:t1:0', hiddenCount: 2, expanded: false });
    expect(rows[3]).toMatchObject({ role: 'assistant', text: 'Here is the ', streaming: true, showMeta: false });
  });

  test("a settled turn folds its steps but keeps the card for what they made", () => {
    const save: EventBody[] = [
      { kind: 'tool.started', turn: 't1', call: 'c1', name: 'mcp__vantage__vantage_write', input: {} },
      { kind: 'tool.ended', call: 'c1', output: 'saved harbor/berth-lights version v2. https://hub.example.com/w/harbor/berth-lights', error: false },
    ];
    const rows = rowsOf([...sent('m1', 'Make the deck'), ...save, text('t1', 1, 'Made it.'), ...ended('t1', 9_000)]);
    expect(ids(rows)).toEqual(['m1', 'turn-fold:t1', 'made:c1:harbor/berth-lights', 't1:1']);
  });

  test('folds settled-turn commentary and work behind a Worked-for row', () => {
    const bodies = [...sent('m1', 'Build it'), text('t1', 0, 'Looking around first.'), ...tool('t1', 'c1'), text('t1', 1, 'Done'), ...ended('t1', 22_000)];
    const collapsed = rowsOf(bodies);
    expect(ids(collapsed)).toEqual(['m1', 'turn-fold:t1', 't1:1']);
    expect(collapsed[1]).toMatchObject({ kind: 'turn-fold', turn: 't1', expanded: false, label: 'Worked for 22s', at: '2026-01-05T09:00:02.000Z' });
    expect(collapsed[2]).toMatchObject({ role: 'assistant', showMeta: true, streaming: false, stopped: false });

    const expanded = rowsOf(bodies, new Set(['t1']));
    expect(ids(expanded)).toEqual(['m1', 'turn-fold:t1', 't1:0', 'c1', 't1:1']);
    expect(expanded[1]).toMatchObject({ kind: 'turn-fold', expanded: true });
  });

  test('a turn with only its answer has nothing to fold', () => {
    expect(ids(rowsOf([...sent('m1', 'Hello'), text('t1', 0, 'Hello.'), ...ended('t1', 900)]))).toEqual(['m1', 't1:0']);
  });

  test('keeps the answer before a short sign-off', () => {
    const rows = rowsOf([...sent('m1', 'Tidy the shop'), ...tool('t1', 'c1'), text('t1', 0, SUMMARY), { kind: 'thinking', turn: 't1', block: 1, delta: 'Saving.' }, text('t1', 2, 'Saved the shop.'), ...ended('t1', 8_000)]);
    expect(ids(rows)).toEqual(['m1', 'turn-fold:t1', 't1:0', 't1:2']);
    // Only the turn's last reply carries the time and the copy button.
    expect(rows.flatMap((row) => (row.kind === 'message' && row.role === 'assistant' ? [row.showMeta] : []))).toEqual([false, true]);
  });

  test('folds completed activity after the terminal response, and keeps a failed one in view', () => {
    const bodies = (error: boolean) => [...sent('m1', 'Check the shop'), ...tool('t1', 'c0'), text('t1', 0, 'The checks are running again. Waiting.'), ...tool('t1', 'c1', error), ...ended('t1', 10_000)];
    expect(ids(rowsOf(bodies(false)))).toEqual(['m1', 'turn-fold:t1', 't1:0']);
    expect(ids(rowsOf(bodies(false), new Set(['t1'])))).toContain('c1');
    expect(ids(rowsOf(bodies(true)))).toContain('c1');
  });

  test.each([[['failed']], [['running']], [['running', 'running']], [['failed', 'failed']], [['failed', 'running']], [['completed', 'failed']], [['failed', 'completed']], [['completed', 'running']], [['running', 'completed']], [['completed', 'completed']], [['failed', 'completed', 'completed']]] as const)(
    'keeps trailing %j tools after the final reply visible while preceding work collapses',
    (statuses) => {
      const trailing = statuses.flatMap((status, i): EventBody[] => [
        { kind: 'tool.started', turn: 't1', call: `after-${i}`, name: 'vantage_read', input: {} },
        ...(status === 'running' ? [] : [{ kind: 'tool.ended', call: `after-${i}`, output: 'ok', error: status === 'failed' } as const]),
      ]);
      const rows = ids(rowsOf([...sent('m1', 'Check the shop'), ...tool('t1', 'before'), text('t1', 0, 'Checked.'), ...trailing, ...ended('t1', 5_000, 'failed', 'The model stopped this turn.')]));
      expect(rows).toContain('turn-fold:t1');
      expect(rows).not.toContain('before');
      statuses.forEach((status, i) => expect(rows.includes(`after-${i}`)).toBe(status !== 'completed'));
    },
  );

  test('keeps the answer before a sign-off that only housekeeping tools separate', () => {
    const watch: EventBody[] = [
      { kind: 'tool.started', turn: 't1', call: 'c2', name: 'mcp__t3-code__watch_pull_request', input: {} },
      { kind: 'tool.ended', call: 'c2', output: 'ok', error: false },
    ];
    const rows = rowsOf([...sent('m1', 'Ship the shop'), ...tool('t1', 'c1'), text('t1', 0, SUMMARY), ...watch, text('t1', 1, 'Watching the release.'), ...ended('t1', 8_000)]);
    expect(ids(rows)).toEqual(['m1', 'turn-fold:t1', 't1:0', 't1:1']);
  });

  test('keeps the previous turn folded while a newly sent message awaits its turn', () => {
    const before = conversationOf([...sent('m1', 'Build it'), ...tool('t1', 'c1'), text('t1', 0, 'Done'), ...ended('t1', 22_000)]);
    const awaiting = deriveTimelineRows({ conversation: before, pending: [pendingSend('send-1', 'yooo')] });
    expect(ids(awaiting)).toEqual(['m1', 'turn-fold:t1', 't1:0', 'send-1']);
    expect(awaiting[3]).toMatchObject({ role: 'user', delivery: 'sending', at: null });

    const started = deriveTimelineRows({ conversation: conversationOf(sent('m2', 'yooo'), before) });
    expect(ids(started)).toEqual(['m1', 'turn-fold:t1', 't1:0', 'm2', WORKING_ROW_ID, LIVE_ACTIVITY_ROW_ID]);
    expect(started[2]).toMatchObject({ showMeta: true });
    expect(started[started.length - 1]).toMatchObject({ kind: 'thinking' });
  });

  test('does not show Thinking once the turn has ended or its reply is streaming', () => {
    const asked = sent('m1', 'Take over the queue');
    expect(rowsOf(asked).at(-1)?.kind).toBe('thinking');
    expect(rowsOf([...asked, ...ended('t1', 500)]).some((row) => row.kind === 'thinking' || row.kind === 'working')).toBe(false);

    const streaming = rowsOf([...asked, text('t1', 0, 'Here is the first paragraph of the answer')]);
    expect(streaming.at(-1)?.id).toBe('t1:0');
    expect(streaming.some((row) => row.kind === 'thinking')).toBe(false);
  });

  test('a tool call, a thought arriving, and a question waiting each show the work themselves', () => {
    const asked = sent('m1', 'Draw the shop');
    const running: EventBody = { kind: 'tool.started', turn: 't1', call: 'c1', name: 'vantage_read', input: {} };
    expect(rowsOf([...asked, running]).some((row) => row.kind === 'thinking')).toBe(false);
    // A call that just finished keeps the row: Sprout is still at work on what it answered.
    expect(rowsOf([...asked, ...tool('t1', 'c1')]).at(-1)).toMatchObject({ kind: 'work-live', id: LIVE_ACTIVITY_ROW_ID, active: true });
    expect(rowsOf([...asked, { kind: 'thinking', turn: 't1', block: 0, delta: 'Hm.' }]).at(-1)).toMatchObject({ kind: 'work-live', id: LIVE_ACTIVITY_ROW_ID, active: true, entry: { itemType: 'reasoning', status: 'inProgress' } });
    const ask: EventBody = { kind: 'ask', ask: 'a1', turn: 't1', body: { kind: 'plan', plan: 'Draw it.' } };
    expect(rowsOf([...asked, ask]).at(-1)).toMatchObject({ kind: 'proposed-plan', plan: 'Draw it.' });
    expect(rowsOf([...asked, ask, { kind: 'ask.answered', ask: 'a1', answer: { allow: true } }]).at(-1)?.kind).toBe('thinking');
  });

  test('a message whose turn has not started still says Sprout is at work, unless its sandbox is still being set up', () => {
    const rows = rowsOf([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'state', state: 'working' }]);
    expect(ids(rows)).toEqual(['m1', WORKING_ROW_ID]);
    expect(rows[1]).toMatchObject({ since: null });
    // The line under the conversation says the sandbox opens (status-line.logic.ts); the agent has not begun.
    const opening: EventBody[] = [{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'state', state: 'working' }, { kind: 'opening', on: 'sandbox' }];
    expect(ids(rowsOf(opening))).toEqual(['m1']);
    expect(ids(rowsOf([...opening, { kind: 'opening', on: null }]))).toEqual(['m1', WORKING_ROW_ID]);
  });

  test('folds a stopped turn once a newer turn has run after it', () => {
    const stopped = [...sent('m1', 'Build it'), ...tool('t1', 'c1'), ...ended('t1', 4_000, 'stopped')];
    // While it is the newest turn, what it did stays in view.
    expect(ids(rowsOf(stopped))).toEqual(['m1', 'c1']);

    const rows = rowsOf([...stopped, ...sent('m2', 'Try again'), ...tool('t2', 'c2'), text('t2', 0, 'Built.'), ...ended('t2', 4_000)]);
    expect(rows.flatMap((row) => (row.kind === 'turn-fold' ? [row.turn] : []))).toEqual(['t1', 't2']);
    expect(rows.some((row) => row.id === 'c1')).toBe(false);
    expect(rows.find((row) => row.id === 'turn-fold:t1')).toMatchObject({ label: 'You stopped after 4s' });
  });

  test('a reply the person stopped says so while it is in view', () => {
    const rows = rowsOf([...sent('m1', 'Build it'), text('t1', 0, 'Here is the first'), ...ended('t1', 1_200, 'stopped')]);
    expect(rows.at(-1)).toMatchObject({ role: 'assistant', showMeta: true, stopped: true });
  });

  test('keeps answered questions in their own row outside turn folds', () => {
    const rows = rowsOf([
      ...sent('m1', 'Draw the shop'),
      ...tool('t1', 'c1'),
      text('t1', 0, 'The till could sit on either side.'),
      { kind: 'ask', ask: 'a1', turn: 't1', body: { kind: 'question', questions: [{ question: 'Which side?', header: 'Side', options: [], multiSelect: false }] } },
      { kind: 'ask.answered', ask: 'a1', answer: { answers: { 'Which side?': 'Right' } } },
      ...tool('t1', 'c2'),
      text('t1', 1, 'Drawn with the till on the right.'),
      ...ended('t1', 30_000),
    ]);
    // The reply the question followed stays with it.
    expect(ids(rows)).toEqual(['m1', 'turn-fold:t1', 't1:0', 'a1', 't1:1']);
  });

  test('puts the live fold after a plan the settled fold leaves in view', () => {
    const planned: EventBody[] = [
      ...sent('m1', 'Plan the shop'),
      { kind: 'ask', ask: 'p1', turn: 't1', body: { kind: 'plan', plan: 'The plan' } },
      { kind: 'ask.answered', ask: 'p1', answer: { allow: true } },
      { kind: 'thinking', turn: 't1', block: 0, delta: 'Going ahead.' },
      text('t1', 1, 'Done as planned.'),
    ];
    const settled = ids(rowsOf([...planned, ...ended('t1', 9_000)]));
    const fold = settled.indexOf('turn-fold:t1');
    expect(fold).toBeGreaterThan(1);
    expect(settled.indexOf('p1')).toBeLessThan(fold);
    // While the turn works, the plan holds the same place: before the work that followed it, where the fold will sit.
    const live = ids(rowsOf(planned));
    expect(live.indexOf('p1')).toBeLessThan(live.indexOf('t1:0'));
  });

  test('a turn sent to the background is one between a line that says what it may take and one that says why it ended', () => {
    const card = { usd: 2.5, steps: 40 };
    const away = (id: string, words: string): EventBody[] => [{ kind: 'sent', id, text: words, background: card }, { kind: 'turn.started', turn: `t${id.slice(1)}`, model: 'harbor-large' }, { kind: 'state', state: 'working' }];
    const asked: EventBody[] = [
      { kind: 'tool.started', turn: 't2', call: 'q1', name: 'AskUserQuestion', input: {} },
      { kind: 'tool.ended', call: 'q1', output: 'Its person is away.', error: true },
    ];
    const rows = rowsOf([...away('m1', 'Count the till'), text('t1', 0, 'Counted.'), ...ended('t1', 4_000), ...away('m2', 'Count the float'), ...asked, text('t2', 1, 'Which drawer?'), ...ended('t2', 3_000), ...sent('m3', 'The first')]);
    const lines = rows.flatMap((row) => (row.kind === 'event' && row.event.type === 'away' ? [[row.id, row.event.label]] : []));
    expect(lines).toEqual([
      ['away:m1', 'In the background, up to $2.50 and 40 steps'],
      ['away-end:t1', 'Finished in the background'],
      ['away:m2', 'In the background, up to $2.50 and 40 steps'],
      ['away-end:t2', 'Ended in the background: it needs you'],
    ]);
    // Each end comes before the next message, and the turn after them is an ordinary one.
    expect(ids(rows).indexOf('away-end:t1')).toBeLessThan(ids(rows).indexOf('away:m2'));
    expect(ids(rows).indexOf('away-end:t2')).toBeLessThan(ids(rows).indexOf('m3'));
    const spent = rowsOf([...away('m1', 'Count the till'), { kind: 'turn.ended', turn: 't1', outcome: 'stopped', model: 'harbor-large', tokens: TOKENS, costUsd: 2.5, ms: 9, limit: 'cost', resumable: true }, { kind: 'state', state: 'done' }]);
    expect(spent.at(-1)).toMatchObject({ id: 'away-end:t1', event: { label: 'Stopped in the background: it spent its $2.50' } });
  });

  test('a failed turn folds the work before its last reply, and keeps what failed after it in view', () => {
    const bodies = [...sent('m1', 'Draw the shop'), ...tool('t1', 'c1'), text('t1', 0, 'Reading the shop.'), ...tool('t1', 'c2', true), ...ended('t1', 4_000, 'failed', 'The model did not answer.')];
    const collapsed = rowsOf(bodies);
    expect(ids(collapsed)).toEqual(['m1', 'turn-fold:t1', 't1:0', 'c2', 'assistant-meta:t1:0', 'failure:t1']);
    expect(collapsed[1]).toMatchObject({ kind: 'turn-fold', label: 'Worked for 4s', expanded: false });
    expect(ids(rowsOf(bodies, new Set(['t1'])))).toEqual(['m1', 'turn-fold:t1', 'c1', 't1:0', 'c2', 'assistant-meta:t1:0', 'failure:t1']);
  });

  test('a failed turn with nothing to fold stays whole and says why under what led to it', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), text('t1', 0, 'Reading the shop.'), ...tool('t1', 'c1', true), ...ended('t1', 300, 'failed', 'The model did not answer.')]);
    expect(ids(rows)).toEqual(['m1', 't1:0', 'c1', 'assistant-meta:t1:0', 'failure:t1']);
    expect(rows.at(-1)).toMatchObject({ kind: 'failure', text: 'The model did not answer.' });
    // The next turn takes the failure's words away.
    expect(rowsOf([...sent('m1', 'Draw'), ...ended('t1', 300, 'failed', 'No.'), ...sent('m2', 'Again')]).some((row) => row.kind === 'failure')).toBe(false);
  });

  test('a compaction joins the turn it happened in, and the latest one stays in view when the turn folds', () => {
    const rows = rowsOf([
      ...sent('m1', 'Carry on'),
      { kind: 'compacted', trigger: 'auto', before: 182_400, after: 24_000 },
      ...tool('t1', 'c1'),
      { kind: 'compacted', trigger: 'auto', before: 150_000 },
      text('t1', 0, 'Done.'),
      ...ended('t1', 61_000),
    ]);
    expect(rows.map((row) => row.kind)).toEqual(['message', 'turn-fold', 'context-compaction', 'message']);
    expect(rows[2]).toMatchObject({ label: 'Context compacted', tokens: null });
    const open = rowsOf([{ kind: 'compacted', trigger: 'manual', before: 182_400, after: 24_000 }]);
    expect(open).toMatchObject([{ kind: 'context-compaction', label: 'You compacted the context 182.4K → 24K tokens', tokens: { before: '182.4K', after: '24K' } }]);
  });

  test("the hub's /compact on a quiet conversation is no message of the person's: only its compaction shows, saying the hub did it", () => {
    const rows = rowsOf([
      ...sent('m1', 'Carry on'),
      text('t1', 0, 'Done.'),
      ...ended('t1', 2_000),
      { kind: 'queued', id: 'm2', text: '/compact', hub: true },
      { kind: 'sent', id: 'm2', text: '/compact', hub: true },
      { kind: 'turn.started', turn: 't2', model: 'harbor-large' },
      { kind: 'compacted', trigger: 'manual', before: 182_400, after: 24_000 },
      ...ended('t2', 9_000),
    ]);
    expect(rows.filter((row) => row.kind === 'message' && row.role === 'user').map((row) => row.id)).toEqual(['m1']);
    expect(rows.find((row) => row.kind === 'context-compaction')).toMatchObject({ title: 'Compacted while quiet, before its cache ran out' });
    expect(conversationOf([{ kind: 'queued', id: 'm2', text: '/compact', hub: true }]).queue).toEqual([]);
  });

  test('the time and copy button of a reply that steps followed move under those steps, and the reply loses them', () => {
    const rows = rowsOf([...sent('m1', 'Draw the shop'), text('t1', 0, 'Checking the shop.'), ...tool('t1', 'c1'), ...tool('t1', 'c2'), ...ended('t1', 300, 'stopped')]);
    expect(rows.map((row) => row.kind)).toEqual(['message', 'message', 'work-toggle', 'assistant-meta']);
    expect(rows[1]).toMatchObject({ showMeta: false, stopped: false });
    expect(rows.at(-1)).toMatchObject({ id: 'assistant-meta:t1:0', text: 'Checking the shop.', stopped: true });
    // A reply that ends its turn keeps them.
    const plain = rowsOf([...sent('m1', 'Draw the shop'), ...tool('t1', 'c1'), text('t1', 0, 'Drawn.'), ...ended('t1', 300)]);
    expect(plain.some((row) => row.kind === 'assistant-meta')).toBe(false);
    expect(plain.at(-1)).toMatchObject({ showMeta: true });
  });

  test('words Sprout sent and a page it drew are rows of their own, never steps, and a call that failed stays a step', () => {
    const show = (call: string, name: string, input: unknown, error = false): EventBody[] => [
      { kind: 'tool.started', turn: 't1', call, name, input },
      { kind: 'tool.ended', call, output: error ? 'refused' : 'Shown to the person.', error },
    ];
    const bodies = [
      ...sent('m1', 'Chart the till'),
      ...tool('t1', 'c1'),
      ...show('s1', 'mcp__sprout__send_to_user', { message: 'Reading the **till** first.' }),
      ...tool('t1', 'c2'),
      ...show('h1', 'mcp__sprout__html_render', { html: '<p>Till</p>', title: 'Till by week' }),
      ...show('h2', 'mcp__sprout__html_render', { html: '<p>x</p>', title: 'Broken' }, true),
    ];
    const rows = rowsOf(bodies);
    // The failed page is the turn's newest step: Sprout is still at work after it, as after any failed step.
    expect(rows.map((row) => row.kind)).toEqual(['message', 'working', 'work', 'sent-message', 'work', 'html-render', 'thinking']);
    expect(rows.at(-1)).toMatchObject({ groupId: 'work-group:h2' });
    expect(rows[3]).toMatchObject({ id: 's1', text: 'Reading the **till** first.' });
    expect(rows[5]).toEqual({ kind: 'html-render', id: 'h1', at: expect.any(String), title: 'Till by week' });
    // Once the turn ends they fold with its work, as T3's do; an earlier try never takes them.
    const settled = rowsOf([...bodies, text('t1', 0, 'Drawn.'), ...ended('t1', 2_000)], new Set(['t1']));
    expect(settled.filter((row) => row.kind === 'sent-message' || row.kind === 'html-render').map((row) => row.id)).toEqual(['s1', 'h1']);
  });

  test('a turn that moved to another copy of the engine says so where it moved; the line folds with the work around it, and stays in view when it is all there is', () => {
    const moved = (why: 'stopping' | 'lost'): EventBody => ({ kind: 'turn.moved', turn: 't1', why });
    const live = rowsOf([...sent('m1', 'Build it'), text('t1', 0, 'Reading. '), moved('stopping')]);
    expect(live.find((row) => row.kind === 'event')).toMatchObject({ event: { type: 'moved', label: 'The hub restarted. Sprout went on from where it was.' } });

    const bodies = [...sent('m1', 'Build it'), text('t1', 0, 'Half an ans'), moved('lost'), text('t1', 1, 'The whole answer.'), ...ended('t1', 9_000)];
    expect(ids(rowsOf(bodies))).toEqual(['m1', 'turn-fold:t1', 't1:1']);
    // What Sprout did before the hub lost it folds as an earlier try, inside the opened turn.
    const open = rowsOf(bodies, new Set(['t1']));
    expect(open.map((row) => row.kind)).toEqual(['message', 'turn-fold', 'attempt-fold', 'event', 'message']);
    expect(open[2]).toMatchObject({ id: 'attempt-fold:moved:5', label: 'Earlier try', expanded: false });
    expect(open[3]).toMatchObject({ event: { type: 'moved', label: 'The hub restarted. Sprout began this answer again.' } });
    expect(ids(rowsOf(bodies, new Set(['t1', 'moved:5'])))).toEqual(['m1', 'turn-fold:t1', 'attempt-fold:moved:5', 't1:0', 'moved:5', 't1:1']);

    const alone = rowsOf([...sent('m1', 'Build it'), moved('stopping'), text('t1', 0, 'Done.'), ...ended('t1', 9_000)]);
    expect(alone.map((row) => row.kind)).toEqual(['message', 'event', 'message']);
  });

  test('a subagent is one card that holds its own steps, and subagents started together are one group', () => {
    const agent = (call: string, description: string): EventBody[] => [
      { kind: 'tool.started', turn: 't1', call, name: 'Agent', input: { description, prompt: `Look at ${description}`, subagent_type: 'general-purpose' } },
      { kind: 'task.started', task: `task-${call}`, description, call, background: false },
    ];
    const step = (call: string, parent: string): EventBody => ({ kind: 'tool.started', turn: 't1', call, name: 'mcp__vantage__vantage_read', input: { addresses: ['harbor/shop'] }, parent });
    const one = rowsOf([...sent('m1', 'Check the shop'), ...agent('a1', 'Read the shop'), step('s1', 'a1')]);
    expect(one.map((row) => row.kind)).toEqual(['message', 'working', 'event']);
    const card = one[2] as Extract<TimelineRow, { kind: 'event' }>;
    expect(card.event).toMatchObject({ type: 'subagent', agents: [{ id: 'a1', title: 'Read the shop', kind: 'general-purpose', prompt: 'Look at Read the shop', status: 'running', steps: [{ id: 's1', status: 'inProgress' }] }] });

    const both = rowsOf([
      ...sent('m1', 'Check the shop'),
      ...agent('a1', 'Read the shop'),
      ...agent('a2', 'Read the till'),
      step('s1', 'a1'),
      { kind: 'tool.ended', call: 's1', output: 'ok', error: false },
      { kind: 'tool.ended', call: 'a1', output: 'The shop is fine.', error: false },
      { kind: 'task.ended', task: 'task-a1', status: 'completed', summary: 'The shop is fine.' },
      { kind: 'tool.ended', call: 'a2', output: 'No till.', error: true },
      text('t1', 0, 'Both read.'),
      ...ended('t1', 9_000),
    ], new Set(['t1']));
    const group = both.find((row): row is Extract<TimelineRow, { kind: 'event' }> => row.kind === 'event');
    expect(group?.event).toMatchObject({ type: 'subagent', agents: [{ id: 'a1', status: 'completed', result: 'The shop is fine.' }, { id: 'a2', status: 'failed', result: 'No till.' }] });
    // A subagent's steps never draw in the conversation's own work.
    expect(ids(both)).not.toContain('s1');
  });

  test('a cleared session and a resumed turn are events of their own', () => {
    const rows = rowsOf([{ kind: 'sent', id: 'm1', text: 'Start over', fresh: true }, { kind: 'sent', id: 'm2', text: 'Start over', resumes: 't1' }]);
    expect(rows.flatMap((row) => (row.kind === 'event' ? [row.event.type] : []))).toEqual(['fresh-session', 'resumed']);
  });

  test('a reply that ended with nothing in it says nothing', () => {
    expect(ids(rowsOf([...sent('m1', 'Hello'), text('t1', 0, '  \n'), ...ended('t1', 200)]))).toEqual(['m1']);
  });

  test("the person's messages in a row read as one group", () => {
    const conversation = conversationOf([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'sent', id: 'm2', text: 'And the till' }]);
    const rows = deriveTimelineRows({ conversation, pending: [pendingSend('send-1', 'And the stock room')] });
    const mine = rows.flatMap((row) => (row.kind === 'message' && row.role === 'user' ? [[row.id, row.delivery, row.groupedWithPrevious, row.groupedWithNext]] : []));
    expect(mine).toEqual([
      ['m1', 'sent', false, true],
      ['m2', 'sent', true, true],
      ['send-1', 'sending', true, false],
    ]);
  });

  test("the messages that wait in the queue are the queue's to show, not the conversation's", () => {
    const conversation = conversationOf([...sent('m1', 'Draw the shop'), { kind: 'queued', id: 'q1', text: 'And the till' }]);
    expect(ids(deriveTimelineRows({ conversation }))).not.toContain('q1');
  });
});

test('a row that says what it said before is the row it was, so only what changed draws again', () => {
  const bodies = [...sent('m1', 'Build it'), { kind: 'compacted', trigger: 'auto', before: 182_400, after: 24_000 } as const, text('t1', 0, 'Looking around first.'), ...tool('t1', 'c1'), text('t1', 1, 'Here ')];
  const conversation = conversationOf(bodies);
  const before = deriveTimelineRows({ conversation });
  const held = new Map(before.map((row) => [row.id, row] as const));
  const after = keepUnchangedRows(held, deriveTimelineRows({ conversation: conversationOf([text('t1', 1, 'it is.')], conversation) }));
  expect(ids(after)).toEqual(ids(before));
  // Only the answer still arriving is a new row.
  expect(after.map((row, index) => row === before[index])).toEqual(before.map((row) => row.id !== 't1:1'));
  expect(after.at(-1)).toMatchObject({ text: 'Here it is.' });
});

describe('the steps and folds the reader chose', () => {
  const rowsIn = (bodies: readonly EventBody[], tools: ChatTools, fold: ChatFold = 'notes', expandedTurns?: ReadonlySet<string>): TimelineRow[] =>
    deriveTimelineRows({ conversation: conversationOf(bodies), view: { tools, fold }, ...(expandedTurns ? { expandedTurns } : {}) });
  const turn = [...sent('m1', 'Check the shop'), text('t1', 0, 'Looking at the till.'), ...tool('t1', 'c1'), ...tool('t1', 'c2', true), text('t1', 1, 'Done'), ...ended('t1', 9_000)];

  test('hide successful leaves out the steps that worked and keeps the one that failed', () => {
    expect(ids(rowsIn(turn, 'hideSuccessful'))).toEqual(['m1', 'turn-fold:t1', 't1:1']);
    expect(ids(rowsIn(turn, 'hideSuccessful', 'notes', new Set(['t1'])))).toEqual(['m1', 'turn-fold:t1', 't1:0', 'c2', 't1:1']);
  });

  test('hide all leaves out every step, and a turn with nothing else to fold has no fold', () => {
    expect(ids(rowsIn([...sent('m1', 'Check the shop'), ...tool('t1', 'c2', true), text('t1', 1, 'Done'), ...ended('t1', 9_000)], 'hideAll'))).toEqual(['m1', 't1:1']);
    // A note no shown step follows is no longer a note between steps: it stays in view.
    expect(ids(rowsIn(turn, 'hideAll'))).toEqual(['m1', 't1:0', 't1:1']);
  });

  test('answers only shows what the person said and the answers a finished turn keeps', () => {
    expect(ids(rowsIn(turn, 'zen'))).toEqual(['m1', 't1:1']);
    const watch: EventBody[] = [
      { kind: 'tool.started', turn: 't1', call: 'c2', name: 'mcp__t3-code__watch_pull_request', input: {} },
      { kind: 'tool.ended', call: 'c2', output: 'ok', error: false },
    ];
    expect(ids(rowsIn([...sent('m1', 'Ship the shop'), ...tool('t1', 'c1'), text('t1', 0, SUMMARY), ...watch, text('t1', 1, 'Watching the release.'), ...ended('t1', 8_000)], 'zen'))).toEqual(['m1', 't1:0', 't1:1']);
  });

  test('answers only holds a turn at work to its newest line until it ends', () => {
    const working = [...sent('m1', 'Check the shop'), text('t1', 0, 'Looking at the till. Then the counter.'), ...tool('t1', 'c1')];
    const rows = rowsIn(working, 'zen');
    expect(ids(rows)).toEqual(['m1', WORKING_ROW_ID, LIVE_ACTIVITY_ROW_ID]);
    expect(rows[2]).toMatchObject({ kind: 'thinking', label: 'Looking at the till.' });
  });

  test("what a step made keeps its card whichever steps show", () => {
    const save: EventBody[] = [
      { kind: 'tool.started', turn: 't1', call: 'c1', name: 'mcp__vantage__vantage_write', input: {} },
      { kind: 'tool.ended', call: 'c1', output: 'saved harbor/berth-lights version v2. https://hub.example.com/w/harbor/berth-lights', error: false },
    ];
    const bodies = [...sent('m1', 'Make the deck'), ...save, text('t1', 1, 'Made it.'), ...ended('t1', 9_000)];
    for (const tools of ['hideSuccessful', 'hideAll', 'zen'] as const) expect(ids(rowsIn(bodies, tools))).toEqual(['m1', 'made:c1:harbor/berth-lights', 't1:1']);
  });

  test('folding steps alone keeps every reply in view, and folding nothing leaves the turn whole', () => {
    expect(ids(rowsIn(turn, 'showAll', 'steps'))).toEqual(['m1', 't1:0', 'turn-fold:t1', 't1:1']);
    expect(ids(rowsIn(turn, 'zen', 'steps'))).toEqual(['m1', 't1:0', 't1:1']);
    const whole = ids(rowsIn(turn, 'showAll', 'off'));
    expect(whole.some((id) => id.startsWith('turn-fold'))).toBe(false);
    expect(whole).toEqual(expect.arrayContaining(['m1', 't1:0', 't1:1']));
    expect(whole.length).toBeGreaterThan(3);
  });
});
