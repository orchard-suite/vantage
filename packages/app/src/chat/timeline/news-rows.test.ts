import { describe, expect, test } from 'bun:test';
import type { AskCard } from '../../../../hub/src/tracking/questions.ts';
import type { AskedQuestion, EventBody, NewsLine } from '../../../../hub/src/sprout/contract.ts';
import type { ChatFold, ChatTools } from '../../../../hub/src/sprout/chat-view.ts';
import { conversationOf } from '../testing/stream.ts';
import { deriveTimelineMinimapItems } from './minimap.logic.ts';
import { standingOf } from './news-rows.ts';
import { newsOf } from './update-fold.ts';
import { deriveTimelineRows, type TimelineRow } from './rows.ts';

const end = (turn: string, ms = 3_400): EventBody[] => [
  { kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.01, ms },
  { kind: 'state', state: 'done' },
];
const started = (n: number): EventBody[] => [{ kind: 'turn.started', turn: `t${n}`, model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const step = (n: number): EventBody[] => [
  { kind: 'tool.started', turn: `t${n}`, call: `c${n}`, name: 'vantage_read', input: {} },
  { kind: 'tool.ended', call: `c${n}`, output: 'ok', error: false },
];
const reply = (n: number, words: string): EventBody => ({ kind: 'text', turn: `t${n}`, block: 1, delta: words });
/** The person says something, and is answered. */
const talk = (n: number): EventBody[] => [{ kind: 'sent', id: `m${n}`, text: 'What is left?' }, ...started(n), reply(n, 'Two items.'), ...end(`t${n}`)];
/** The hub wakes the conversation, and the agent reads and answers. */
const wake = (n: number, news: readonly NewsLine[], words = 'The page opens faster now.'): EventBody[] => [{ kind: 'sent', id: `m${n}`, text: 'Vantage: the work you started (Beacon) moved.', hub: true, news }, ...started(n), ...step(n), reply(n, words), ...end(`t${n}`)];

const SHIPPED: NewsLine = { what: 'shipped', key: 'BCN-1', title: 'Show the prices' };
const ASKS: NewsLine = { what: 'asks', key: 'BCN-2', title: 'Pick the units', question: 'q1' };
const CARD = { api: '/api/v1/items/BCN-2/answer', id: 'q1', text: 'Which units?', choices: [] } as unknown as AskCard;
const open: AskedQuestion = { id: 'q1', key: 'BCN-2', title: 'Pick the units', text: 'Which units?', places: ['m2'], state: 'open', card: CARD };
const answered: AskedQuestion = { id: 'q1', key: 'BCN-2', title: 'Pick the units', text: 'Which units?', places: ['m2'], state: 'answered', answer: 'Cents', mine: true };

interface Shown {
  readonly questions?: readonly AskedQuestion[];
  readonly opened?: readonly string[];
  readonly tools?: ChatTools;
  readonly fold?: ChatFold;
}
const rowsOf = (bodies: readonly EventBody[], { questions = [], opened = [], tools = 'showAll', fold = 'notes' }: Shown = {}): TimelineRow[] =>
  deriveTimelineRows({ conversation: conversationOf(bodies), chief: true, asked: { list: questions, current: true }, expandedTurns: new Set(opened), view: { tools, fold } });
const kinds = (rows: readonly TimelineRow[]): string[] => rows.map((r) => r.kind);
const lines = (rows: readonly TimelineRow[]): string[] => rows.flatMap((r) => (r.kind === 'update' ? [`${r.word} ${r.title}`] : r.kind === 'checked-in' ? [r.label] : []));

describe('what the hub woke the conversation with', () => {
  test("a wake's words and steps stay out of the talk under every way the reader shows steps, and one press opens them all", () => {
    for (const tools of ['showAll', 'hideSuccessful', 'hideAll', 'zen'] as const) {
      for (const fold of ['notes', 'steps', 'off'] as const) {
        const bodies = [...talk(1), ...wake(2, [SHIPPED]), ...talk(3)];
        const closed = rowsOf(bodies, { tools, fold });
        expect(kinds(closed)).toEqual(['message', 'message', 'update', 'message', 'message']);
        const opened = rowsOf(bodies, { tools, fold, opened: ['update:t2'] });
        expect(opened.filter((r) => r.under && r.kind === 'message').length).toBe(1);
        expect(opened.filter((r) => r.kind === 'update-foot').length).toBe(1);
      }
    }
  });

  test('a wake with nothing new is one quiet line that says how long it took', () => {
    const rows = rowsOf([...talk(1), ...wake(2, [], 'Nothing to add.')]);
    expect(lines(rows)).toEqual(['Checked in for 3.4 s. Nothing new.']);
    expect(kinds(rowsOf([...talk(1), ...wake(2, [], 'Nothing to add.')], { opened: ['update:t2'] }))).toEqual(['message', 'message', 'checked-in', 'update-foot']);
  });

  test('a question shows its card only until the person talks on; then it waits over the box, its line stays, and an answer closes both', () => {
    const asked = [...talk(1), ...wake(2, [ASKS], 'Nothing to add.')];
    const now = rowsOf(asked, { questions: [open] });
    expect([lines(now), kinds(now).includes('turn-asks')]).toEqual([['Asks you Pick the units'], true]);
    const later = [...asked, ...talk(3)];
    const past = rowsOf(later, { questions: [open] });
    expect([lines(past), kinds(past).includes('turn-asks')]).toEqual([['Asked you Pick the units'], false]);
    expect(deriveTimelineMinimapItems(past).filter((i) => i.waits).map((i) => i.userText)).toEqual(['Asked you: Which units?']);
    // Before the questions are read, an old one never reads as one that still waits.
    const unread = deriveTimelineRows({ conversation: conversationOf(later), chief: true, expandedTurns: new Set(), view: { tools: 'showAll', fold: 'notes' } });
    expect([lines(unread), deriveTimelineMinimapItems(unread).some((i) => i.waits)]).toEqual([['Asked you Pick the units'], false]);
    const strip = (questions: readonly AskedQuestion[], bodies = later) => standingOf(conversationOf(bodies), { list: questions, current: true }, true, false).past.map((q) => q.id);
    expect([strip([open], asked), strip([open]), strip([answered])]).toEqual([[], ['q1'], []]);
    // A run started here holds its item's question on its own panel, so no wake draws the card again and the line over the box says it waits.
    const work = { title: 'Pick the units', done: ['It has units'], template: 'coder' };
    const panel: EventBody[] = [
      { kind: 'offer', offer: 'off_1', turn: 't1', card: { work, facts: { makers: [], runs: { at: 0, of: 3 }, places: [], place: '' } } },
      { kind: 'offer.settled', offer: 'off_1', end: { outcome: 'started', title: work.title, text: 'It is on its way.', href: '/w/beacon/work/BCN-2' } },
    ];
    const run = [...talk(1), ...panel, ...wake(2, [ASKS], 'Nothing to add.')];
    expect([kinds(rowsOf(run, { questions: [open] })).includes('turn-asks'), strip([open], run)]).toEqual([false, ['q1']]);
    // Snoozed, it is one line that brings it back, and nothing asks, in the talk or over the box.
    const off: AskedQuestion = { ...open, snoozed: '2099-01-08T15:00:00.000Z' };
    for (const bodies of [asked, later]) {
      const folded = rowsOf(bodies, { questions: [off] });
      expect(folded.flatMap((r) => (r.kind === 'update' ? [[r.word, r.snoozed]] : []))).toEqual([['Snoozed', 'BCN-2']]);
      expect([kinds(folded).includes('turn-asks'), deriveTimelineMinimapItems(folded).some((i) => i.waits), strip([off], bodies)]).toEqual([false, false, []]);
    }
    const done = rowsOf(later, { questions: [answered] });
    expect([lines(done), deriveTimelineMinimapItems(done).some((i) => i.waits)]).toEqual([['You answered Cents'], false]);
  });

  test("a move that is no longer the person's stops asking for them", () => {
    const needs: NewsLine = { what: 'needs', key: 'BCN-3', title: 'Read the plan', says: 'The next move is yours.' };
    const move: AskedQuestion = { id: 'move:m2:BCN-3', key: 'BCN-3', title: 'Read the plan', text: 'The next move is yours.', step: true, places: ['m2'], state: 'open' };
    const bodies = [...talk(1), ...wake(2, [needs]), ...talk(3)];
    expect([lines(rowsOf(bodies, { questions: [move] })), lines(rowsOf(bodies, { questions: [{ ...move, state: 'gone' }] }))]).toEqual([['Needs you Read the plan'], ['Needed you Read the plan']]);
  });

  test('a question told of twice is drawn once, where it was first asked', () => {
    const twice = [...talk(1), ...wake(2, [ASKS]), ...wake(3, [ASKS, SHIPPED])];
    expect(lines(rowsOf(twice, { questions: [{ ...open, places: ['m2', 'm3'] }] }))).toEqual(['Asks you Pick the units', 'Shipped Show the prices']);
  });

  test('updates between two messages share one line that counts them and opens to each, and one that still waits on the person is never folded in', () => {
    const STOPPED: NewsLine = { what: 'stopped', key: 'BCN-4', title: 'Print the labels' };
    const bodies = [...talk(1), ...wake(2, [ASKS]), ...wake(3, [SHIPPED]), ...wake(4, [], 'Nothing to add.'), ...wake(5, [STOPPED]), ...talk(6), ...wake(7, [SHIPPED])];
    const fold = (rows: readonly TimelineRow[]) => rows.flatMap((r) => (r.kind === 'updates' ? [r.counts.map((c) => `${c.n} ${c.what}`).join(', ')] : []));
    const waits = rowsOf(bodies, { questions: [open] });
    expect([fold(waits), lines(waits)]).toEqual([['1 stopped, 1 shipped, 1 checked'], ['Asked you Pick the units', 'Shipped Show the prices']]);
    const settled = rowsOf(bodies, { questions: [answered] });
    expect([fold(settled), lines(settled)]).toEqual([['1 stopped, 1 shipped, 1 answered, 1 checked'], ['Shipped Show the prices']]);
    const line = settled.find((r) => r.kind === 'updates');
    // What one of its lines opens is under that line once both are open.
    const all = rowsOf(bodies, { questions: [answered], opened: [line?.kind === 'updates' ? line.opens : '', 'update:t3'] });
    expect([lines(all).length, all.filter((r) => r.under && r.kind === 'message').length]).toEqual([5, 1]);
    expect([newsOf(settled, 'm5')?.row, newsOf(settled, 'm5')?.update.title, newsOf(settled, 'm4')]).toEqual([line?.id, 'Print the labels', undefined]);
  });
});

describe('what shipped, which starts no turn', () => {
  const news = (id: string, lines: readonly NewsLine[] = [SHIPPED]): EventBody => ({ kind: 'news', id, news: lines });

  test('one that comes while an answer runs parts none of its words, and stands under it', () => {
    const running: EventBody[] = [{ kind: 'sent', id: 'm1', text: 'What is left?' }, ...started(1), reply(1, 'Two '), news('nws_1'), reply(1, 'items.')];
    const live = rowsOf(running);
    expect(live.flatMap((r) => (r.kind === 'message' && r.role === 'assistant' ? [[r.text, r.streaming]] : []))).toEqual([['Two items.', true]]);
    expect(lines(live)).toEqual(['Shipped Show the prices']);
    expect(kinds(rowsOf([...running, ...end('t1'), ...talk(2)]))).toEqual(['message', 'message', 'update', 'message', 'message']);
  });

  test("it takes none of a wake's rows, and says whether the change is live", () => {
    const bodies = [...talk(1), ...wake(2, [ASKS]), news('nws_1'), ...talk(3)];
    const rows = deriveTimelineRows({ conversation: conversationOf(bodies), chief: true, asked: { list: [answered], current: true, shipped: { 'BCN-1': { url: 'https://hub.example.com/w/beacon/work/BCN-1', live: 'Not live yet' } } }, expandedTurns: new Set(['update:t2', 'updates:text:t1:1']), view: { tools: 'showAll', fold: 'notes' } });
    const all = rows.flatMap((r) => (r.kind === 'updates' ? r.counts.map((c) => `${c.n} ${c.what}`) : []));
    expect(all).toEqual(['1 shipped', '1 answered']);
    const alone = deriveTimelineRows({ conversation: conversationOf([...talk(1), news('nws_1', [{ ...SHIPPED, says: 'Part of Beacon.' }])]), chief: true, asked: { list: [], current: true, shipped: { 'BCN-1': { url: 'https://hub.example.com/w/beacon/work/BCN-1', live: 'Not live yet' } } }, expandedTurns: new Set(), view: { tools: 'showAll', fold: 'notes' } });
    expect(alone.at(-1)).toMatchObject({ kind: 'update', says: 'Part of Beacon. Not live yet', page: '/w/beacon/work/BCN-1' });
  });
});

describe('a message from another chat', () => {
  const CHAT: NewsLine = { what: 'chat', key: 'cnv_x', title: 'Prices', says: 'The table moved.', step: 1 };

  test('stands as its own row with the answer in plain sight under it, and an answer that says nothing is left out', () => {
    const at = (words: string) => rowsOf([...talk(1), ...wake(2, [CHAT], words)], { tools: 'hideAll' });
    const answered = at('I moved the import to the new table.');
    expect(answered.filter((r) => r.kind === 'chat-message').map((r) => r.kind === 'chat-message' && [r.title, r.says, r.href])).toEqual([['Prices', 'The table moved.', '/sprout/cnv_x']]);
    expect(answered.at(-1)).toMatchObject({ kind: 'message', role: 'assistant', text: 'I moved the import to the new table.' });
    expect(answered.some((r) => r.kind === 'update' || r.kind === 'checked-in')).toBe(false);
    expect(at('Nothing to add.').some((r) => r.kind === 'message' && r.text === 'Nothing to add.')).toBe(false);
  });

  test('one that reaches a turn under way hides nothing that turn says', () => {
    const rows = rowsOf([{ kind: 'sent', id: 'm1', text: 'What is left?' }, ...started(1), { kind: 'sent', id: 'm2', text: 'Vantage: a message', hub: true, news: [CHAT] }, reply(1, 'Two items.'), ...end('t1')]);
    expect(kinds(rows)).toContain('chat-message');
    expect(rows.some((r) => r.kind === 'message' && r.role === 'assistant' && r.text === 'Two items.')).toBe(true);
  });
});
