import { withDom } from '../../testing/dom.ts';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { page } from '../testing/page.ts';
import { conversationOf } from '../testing/stream.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { MessagesTimeline } from './messages-timeline.tsx';
import { forgetTimelinePosition } from './timeline-scroll-anchoring.ts';

withDom();
// What one test left open is not the next one's.
afterEach(() => forgetTimelinePosition('c1'));

/** A resize observer that never reports: these tests measure nothing. */
class QuietResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

let realResizeObserver: typeof ResizeObserver | undefined;
beforeAll(() => {
  realResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = QuietResizeObserver as unknown as typeof ResizeObserver;
});
afterAll(() => {
  if (realResizeObserver) globalThis.ResizeObserver = realResizeObserver;
});

const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };
const sent = (id: string, words: string): EventBody[] => [{ kind: 'sent', id, text: words }, { kind: 'turn.started', turn: `t${id.slice(1)}`, model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const ended = (turn: string): EventBody[] => [
  { kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms: 22_000 },
  { kind: 'state', state: 'done' },
];
const text = (turn: string, block: number, delta: string): EventBody => ({ kind: 'text', turn, block, delta });
const thought = (turn: string, block: number, delta: string): EventBody => ({ kind: 'thinking', turn, block, delta });
const reading = (turn: string, call: string, address: string): EventBody => ({ kind: 'tool.started', turn, call, name: 'mcp__vantage__vantage_read', input: { addresses: [address] } });
const answered = (call: string, output = 'ok', error = false): EventBody => ({ kind: 'tool.ended', call, output, error });

function show(bodies: readonly EventBody[], conversationId = 'c1') {
  const draw = (events: readonly EventBody[], id: string) => (
    <ToastProvider>
      <MessagesTimeline conversationId={id} conversation={conversationOf(events)} pending={[]} loading={false} endInset={0} hideEmpty={false} onShowScrollToEndChange={() => undefined} />
    </ToastProvider>
  );
  const view = render(draw(bodies, conversationId));
  return { then: (more: readonly EventBody[], id = conversationId) => view.rerender(draw([...bodies, ...more], id)) };
}

const kinds = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>('[data-timeline-row-kind]')].map((row) => row.dataset['timelineRowKind']);
const live = (): HTMLElement => document.querySelector<HTMLElement>('[data-live-activity="true"]')!;
const steps = (): (string | null)[] => [...document.querySelectorAll('[data-work-entry-id]')].map((row) => row.getAttribute('data-work-entry-id'));
const step = (id: string): HTMLElement => document.querySelector<HTMLElement>(`[data-work-entry-id="${id}"] [role="button"]`)!;

describe('the steps of a turn at work', () => {
  const working = [...sent('m1', 'Draw the shop'), thought('t1', 0, '**Placing the till**\n\nIt goes by the door.'), reading('t1', 'c1', 'shop/till'), answered('c1', 'The till takes cards.'), reading('t1', 'c2', 'shop/counter')];

  test('one row names what Sprout is doing now, under its newest thought', () => {
    show(working);
    expect(kinds()).toEqual(['message', 'working', 'work-live']);
    const row = live();
    expect(row.tagName).toBe('BUTTON');
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(row.textContent).toBe('Placing the tillReading shop/counter');
    // The shine is drawn beside the label, never as a second copy of its words.
    expect(row.querySelector('.live-shine')?.getAttribute('data-label')).toBe('Reading shop/counter');
    expect(steps()).toEqual([]);
  });

  test('a press opens every step of the group, and the row keeps naming the newest', () => {
    const view = show(working);
    fireEvent.click(live());
    expect(live().getAttribute('aria-expanded')).toBe('true');
    expect(kinds()).toEqual(['message', 'working', 'work-live', 'work']);
    expect(page().getByRole('region', { name: 'Tool calls' })).not.toBeNull();
    expect(steps()).toEqual(['t1:0', 'c1', 'c2']);
    // Opened, the thought is one of the steps, so the row no longer repeats it.
    expect(live().textContent).toBe('Reading shop/counter');
    expect(step('c1').textContent).toContain('Read shop/till');

    view.then([answered('c2'), reading('t1', 'c3', 'shop/dock')]);
    expect(steps()).toEqual(['t1:0', 'c1', 'c2', 'c3']);
    expect(live().textContent).toBe('Reading shop/dock');

    fireEvent.click(live());
    expect(steps()).toEqual([]);
  });

  test('a step opens to what the tool was given and what it answered, and stays open while its group closes and opens', () => {
    show(working);
    fireEvent.click(live());
    const call = step('c1');
    expect(call.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(call);
    expect(step('c1').getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-work-entry-id="c1"] pre')?.textContent).toBe('vantage_read input\n{\n  "addresses": [\n    "shop/till"\n  ]\n}\n\nThe till takes cards.');

    fireEvent.click(live());
    fireEvent.click(live());
    expect(step('c1').getAttribute('aria-expanded')).toBe('true');

    fireEvent.keyDown(step('c1'), { key: 'Enter' });
    expect(step('c1').getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-work-entry-id="c1"] pre')).toBeNull();
  });

  test('a thought opens to all it said', () => {
    show(working);
    fireEvent.click(live());
    expect(page().queryByText('It goes by the door.')).toBeNull();
    fireEvent.click(step('t1:0'));
    expect(page().getByText('It goes by the door.')).not.toBeNull();
    expect(step('t1:0').textContent).toContain('Thought');
  });

  test('after a call that failed, Sprout is thinking again, and that row opens the call', () => {
    show([...sent('m1', 'Draw the shop'), reading('t1', 'c1', 'shop/till'), answered('c1', 'No such thing.', true)]);
    expect(kinds()).toEqual(['message', 'working', 'thinking']);
    expect(live().tagName).toBe('BUTTON');
    expect(live().textContent).toBe('Thinking');
    fireEvent.click(live());
    expect(steps()).toEqual(['c1']);
    expect(step('c1').getAttribute('aria-label')).toBe('Failed to read shop/till, tool call failed');
    expect(page().getByRole('img', { name: 'Tool call failed' })).not.toBeNull();
  });

  test('before anything shows it, Sprout is thinking, and nothing opens', () => {
    show(sent('m1', 'Draw the shop'));
    expect(live().tagName).toBe('DIV');
    expect(live().textContent).toBe('Thinking');
  });
});

describe('the steps of a finished turn', () => {
  const finished = [
    ...sent('m1', 'Draw the shop'),
    text('t1', 0, 'Looking around first.'),
    reading('t1', 'c1', 'shop/till'),
    answered('c1'),
    reading('t1', 'c2', 'shop/counter'),
    answered('c2', 'No such thing.', true),
    text('t1', 1, 'Here it is.'),
    ...ended('t1'),
  ];

  test('fold to one line that sums them up, says a failure, and opens to each step', () => {
    show(finished);
    fireEvent.click(page().getByRole('button', { name: 'Worked for 22s' }));
    expect(kinds()).toEqual(['message', 'turn-fold', 'message', 'work-toggle', 'message']);
    const line = page().getByRole('button', { name: 'Read 2 things, tool call failed' });
    expect(line.getAttribute('aria-expanded')).toBe('false');
    expect(line.textContent).toContain('Read 2 things');

    fireEvent.click(line);
    expect(line.getAttribute('aria-expanded')).toBe('true');
    expect(kinds()).toEqual(['message', 'turn-fold', 'message', 'work-toggle', 'work', 'message']);
    expect(steps()).toEqual(['c1', 'c2']);
    expect(step('c2').textContent).toContain('Failed to read shop/counter');

    fireEvent.click(line);
    expect(steps()).toEqual([]);
  });

  test('a group of thoughts alone opens to the thoughts in full', () => {
    show([...sent('m1', 'Draw the shop'), thought('t1', 0, 'Three parts.'), text('t1', 1, 'Looking around first.'), thought('t1', 2, 'The till first.'), thought('t1', 3, 'Then the counter, by the window.'), text('t1', 4, 'Here it is.'), ...ended('t1')]);
    fireEvent.click(page().getByRole('button', { name: 'Worked for 22s' }));
    const line = page().getByRole('button', { name: 'Thought (×2)' });
    fireEvent.click(line);
    // The thought before the first reply is a row of its own; the opened group adds no rows of steps.
    expect(steps()).toEqual(['t1:0']);
    expect(page().getByText('Then the counter, by the window.')).not.toBeNull();
  });

  test('what the reader opened starts over with the next conversation', () => {
    const view = show(finished);
    fireEvent.click(page().getByRole('button', { name: 'Worked for 22s' }));
    fireEvent.click(page().getByRole('button', { name: 'Read 2 things, tool call failed' }));
    expect(steps()).toEqual(['c1', 'c2']);
    view.then([], 'c2');
    expect(steps()).toEqual([]);
    expect(kinds()).toEqual(['message', 'turn-fold', 'message']);
  });
});
