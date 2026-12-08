import { withDom } from '../../testing/dom.ts';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import type { Quote } from '../../../../hub/src/sprout/quotes.ts';
import { quoteAddress } from '../quote/quote-link.ts';
import { page, settle } from '../testing/page.ts';
import { conversationOf } from '../testing/stream.ts';
import type { PendingSend } from '../thread/chat-view.logic.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { MessagesTimeline } from './messages-timeline.tsx';
import { forgetTimelinePosition } from './timeline-scroll-anchoring.ts';

withDom();

/** A resize observer the test drives: it says how tall an element is when the test says so. */
class FakeResizeObserver {
  static last: FakeResizeObserver | null = null;
  readonly targets = new Set<Element>();
  constructor(readonly deliver: (entries: readonly ResizeObserverEntry[]) => void) {
    FakeResizeObserver.last = this;
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
  }
}

const copied: string[] = [];
let realResizeObserver: typeof ResizeObserver | undefined;
beforeAll(() => {
  realResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
});
afterAll(() => {
  if (realResizeObserver) globalThis.ResizeObserver = realResizeObserver;
});
// What one test left open is not the next one's.
afterEach(() => {
  forgetTimelinePosition('c1');
  forgetTimelinePosition('c2');
});

/** Tells the page an element is now this tall, as the browser would after layout. */
function measures(target: Element, height: number): void {
  act(() => FakeResizeObserver.last?.deliver([{ target, contentRect: { width: 320, height }, borderBoxSize: [{ blockSize: height, inlineSize: 320 }] } as unknown as ResizeObserverEntry]));
}

const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };
const sent = (id: string, text: string): EventBody[] => [{ kind: 'sent', id, text }, { kind: 'turn.started', turn: `t${id.slice(1)}`, model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const ended = (turn: string, ms: number, outcome: 'done' | 'stopped' | 'failed' = 'done', error?: string): EventBody[] => [
  { kind: 'turn.ended', turn, outcome, model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms, ...(error ? { error } : {}) },
  { kind: 'state', state: outcome === 'failed' ? 'failed' : 'done' },
];
const text = (turn: string, block: number, delta: string): EventBody => ({ kind: 'text', turn, block, delta });
const tool = (turn: string, call: string): EventBody[] => [
  { kind: 'tool.started', turn, call, name: 'vantage_read', input: {} },
  { kind: 'tool.ended', call, output: 'ok', error: false },
];

function show(bodies: readonly EventBody[], pending: readonly PendingSend[] = []) {
  const draw = (events: readonly EventBody[]) => (
    <ToastProvider>
      <MessagesTimeline conversationId="c1" conversation={conversationOf(events)} pending={pending} loading={false} endInset={0} hideEmpty={false} onShowScrollToEndChange={() => undefined} />
    </ToastProvider>
  );
  const view = render(draw(bodies));
  return { then: (more: readonly EventBody[]) => view.rerender(draw([...bodies, ...more])) };
}

const kinds = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>('[data-timeline-row-kind]')].map((row) => row.dataset['timelineRowKind']);

describe('the conversation as rows', () => {
  test('a finished turn folds behind how long it took, and a press shows and hides what led to its answer', () => {
    show([...sent('m1', 'Draw the shop'), text('t1', 0, 'Looking around first.'), ...tool('t1', 'c1'), text('t1', 1, 'Here it is.'), ...ended('t1', 22_000)]);
    const fold = page().getByRole('button', { name: 'Worked for 22s' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(kinds()).toEqual(['message', 'turn-fold', 'message']);
    expect(page().queryByText('Looking around first.')).toBeNull();
    expect(page().getByText('Here it is.')).not.toBeNull();

    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(kinds()).toEqual(['message', 'turn-fold', 'message', 'work', 'message']);
    expect(page().getByText('Looking around first.')).not.toBeNull();

    fireEvent.click(fold);
    expect(kinds()).toEqual(['message', 'turn-fold', 'message']);
  });

  test('a turn at work says how long it has worked, and that Sprout is thinking until something shows it', () => {
    const view = show(sent('m1', 'Draw the shop'));
    expect(kinds()).toEqual(['message', 'working', 'thinking']);
    expect(document.querySelector('[data-timeline-row-kind="working"]')?.textContent).toMatch(/^Working for \d+/);
    expect(document.querySelector('[data-live-activity="true"]')?.textContent).toBe('Thinking');

    view.then([text('t1', 0, 'Here it ')]);
    expect(kinds()).toEqual(['message', 'working', 'message']);
    // An answer still arriving has no time and nothing to copy yet.
    expect(page().getAllByRole('button', { name: 'Copy message' })).toHaveLength(1);

    view.then([text('t1', 0, 'Here it is.'), ...ended('t1', 4_200)]);
    expect(kinds()).toEqual(['message', 'message']);
    expect(page().getAllByRole('button', { name: 'Copy message' })).toHaveLength(2);
  });

  test('the answer that ends a turn copies its own words, and says so for a moment', async () => {
    copied.length = 0;
    show([...sent('m1', 'Draw the shop'), text('t1', 0, 'Here it is.'), ...ended('t1', 900)]);
    const answer = document.querySelector<HTMLElement>('[data-message-role="assistant"]')!;
    const copy = answer.querySelector<HTMLButtonElement>('button[aria-label="Copy message"]')!;
    fireEvent.click(copy);
    await settle();
    expect(copied).toEqual(['Here it is.']);
    expect(copy.disabled).toBe(true);
  });

  test('a reply the person cut short says so', () => {
    show([...sent('m1', 'Draw the shop'), text('t1', 0, 'Here is the fir'), ...ended('t1', 1_500, 'stopped')]);
    expect(page().getByText('Stopped')).not.toBeNull();
  });

  test("the person's words show as they typed them, never as markup", () => {
    show([{ kind: 'sent', id: 'm1', text: 'Make it <b>bold</b>\n<img src=x onerror=alert(1)>' }]);
    const bubble = document.querySelector('[data-user-message-bubble]')!;
    expect(bubble.querySelector('b, img')).toBeNull();
    expect(bubble.textContent).toContain('Make it <b>bold</b>\n<img src=x onerror=alert(1)>');
    expect(page().getByRole('heading', { name: 'You' })).not.toBeNull();
  });

  test('a long message folds to its first lines, and the reader opens and closes it', () => {
    show([{ kind: 'sent', id: 'm1', text: 'Line\n'.repeat(60) }]);
    const body = document.querySelector<HTMLElement>('[data-user-message-body]')!;
    expect(body.dataset['userMessageCollapsed']).toBe('false');
    expect(page().queryByRole('button', { name: 'Show full message' })).toBeNull();

    // Shorter than two folds: nothing to gain by folding it.
    measures(body.firstElementChild!, 300);
    expect(page().queryByRole('button', { name: 'Show full message' })).toBeNull();

    measures(body.firstElementChild!, 900);
    expect(body.dataset['userMessageCollapsed']).toBe('true');
    const open = page().getByRole('button', { name: 'Show full message' });
    expect(open.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(open);
    expect(body.dataset['userMessageCollapsed']).toBe('false');
    fireEvent.click(page().getByRole('button', { name: 'Show less' }));
    expect(body.dataset['userMessageCollapsed']).toBe('true');
  });

  test('a message still on its way says so under its words, and one that waits is the queue\'s to show', () => {
    show([...sent('m1', 'Draw the shop'), { kind: 'queued', id: 'm2', text: 'And the dock' }], [{ key: 'send-1', text: 'And the quay', conversation: 'c1', known: new Set(['m1', 'm2']) }]);
    const notes = [...document.querySelectorAll<HTMLElement>('[data-user-message-delivery]')].map((note) => `${note.dataset['userMessageDelivery']}: ${note.textContent}`);
    expect(notes).toEqual(['sending: Sending']);
    expect(page().queryByText('And the dock')).toBeNull();
  });

  test('a compaction is a rule that says how much room it made', () => {
    show([...sent('m1', 'Draw the shop'), { kind: 'compacted', trigger: 'auto', before: 182_400, after: 24_000 }, text('t1', 0, 'Here it is.')]);
    expect(page().getByRole('separator', { name: 'Context compacted 182.4K → 24K tokens' })).not.toBeNull();
  });

  test('a turn that moved to another copy of the engine is a rule that says so', () => {
    show([...sent('m1', 'Draw the shop'), text('t1', 0, 'Reading. '), { kind: 'turn.moved', turn: 't1', why: 'stopping' }, text('t1', 1, 'Here it is.')]);
    expect(page().getByRole('separator', { name: 'The hub restarted. Sprout went on from where it was.' })).not.toBeNull();
  });

  test('a turn that failed says why, aloud', () => {
    show([...sent('m1', 'Draw the shop'), ...ended('t1', 10, 'failed', 'The model did not answer.')]);
    expect(page().getByRole('alert').textContent).toBe('The model did not answer.');
  });

  test('the end of the conversation says what waits for the person and what still runs behind it', () => {
    const view = show([...sent('m1', 'Draw the shop'), { kind: 'task.started', task: 'k1', description: 'Index the shop', background: true }, text('t1', 0, 'Started it.'), ...ended('t1', 900)]);
    expect(document.querySelector('[data-thread-now-line="background-work"]')?.textContent).toBe('Running · Index the shop');
    view.then([{ kind: 'task.ended', task: 'k1', status: 'completed', summary: 'Indexed.' }]);
    expect(document.querySelector('[data-thread-now-line]')).toBeNull();
  });

  test('nothing said yet says so', () => {
    show([]);
    expect(page().getByText('Nothing has been said here yet.')).not.toBeNull();
  });

  test('the conversation is a named region, and not a live one: what is read aloud is said elsewhere', () => {
    show(sent('m1', 'Draw the shop'));
    const region = page().getByRole('region', { name: 'Conversation' });
    expect(region.getAttribute('aria-live')).toBeNull();
    expect(page().queryByRole('log')).toBeNull();
    // The room a framed message needs is kept by an element after the last row, out of a screen reader's way.
    expect(region.lastElementChild?.getAttribute('data-timeline-end-space')).toBe('true');
    expect(region.lastElementChild?.getAttribute('aria-hidden')).toBe('true');
  });

  test("an act held for the person's Send is a card that says what will go and to whom; Send is one press, a refusal shows on the card, and the card then says how it ended", async () => {
    const held: EventBody = { kind: 'act.held', act: 'a1', turn: 't1', tool: 'mail.send', body: { title: 'Sends a message.', to: ['cy@example.com'], lines: ['POST /me/sendMail', 'subject: Hello'] } };
    const waits: EventBody[] = [...sent('m1', 'Write to Cy'), ...tool('t1', 'c1'), held, text('t1', 0, 'It waits for your Send.'), { kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms: 3_000 }, { kind: 'state', state: 'waiting' }];
    const presses: [string, boolean][] = [];
    let answer = (): Promise<unknown> => Promise.reject(new Error('You have not signed in for this tool yet. Sign in here, then press Send again: https://hub.example.com/pass'));
    const draw = (events: readonly EventBody[]) => (
      <ToastProvider>
        <MessagesTimeline conversationId="c1" conversation={conversationOf(events)} pending={[]} loading={false} endInset={0} hideEmpty={false} onShowScrollToEndChange={() => undefined} onAct={(act, send) => (presses.push([act, send]), answer())} />
      </ToastProvider>
    );
    const view = render(draw(waits));
    // The card stays in view where the turn made it, outside the fold.
    expect(kinds()).toEqual(['message', 'turn-fold', 'act', 'message']);
    const card = page().getByRole('region', { name: 'Waits for your Send: Sends a message.' });
    expect(card.textContent).toContain('To cy@example.com');
    expect(card.querySelector('pre')?.textContent).toBe('POST /me/sendMail\nsubject: Hello');
    expect(document.querySelector('[data-thread-now-line="attention:act"]')?.textContent).toBe('One act waits for your Send');

    fireEvent.click(page().getByRole('button', { name: 'Send' }));
    await settle();
    expect(presses).toEqual([['a1', true]]);
    const refused = page().getAllByRole('alert').find((el) => card.contains(el));
    expect(refused?.textContent).toStartWith('You have not signed in for this tool yet.');
    expect(refused?.querySelector('a')?.getAttribute('href')).toBe('https://hub.example.com/pass');

    answer = () => Promise.resolve({ outcome: 'sent', text: 'Sent.' });
    fireEvent.click(page().getByRole('button', { name: 'Send' }));
    await settle();
    expect(presses).toEqual([['a1', true], ['a1', true]]);
    view.rerender(draw([...waits, { kind: 'act.settled', act: 'a1', outcome: 'sent', text: 'Sent.' }, { kind: 'state', state: 'done' }]));
    const done = page().getByRole('region', { name: 'You sent this: Sends a message.' });
    expect(done.textContent).toContain('Sent.');
    expect(done.querySelector('pre')?.textContent).toBe('POST /me/sendMail\nsubject: Hello');
    expect(page().queryByRole('button', { name: 'Send' })).toBeNull();
    expect(page().queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(document.querySelector('[data-thread-now-line="attention:act"]')).toBeNull();
  });

  test('a conversation opens with what the reader had opened when they left it', async () => {
    const shop = conversationOf([...sent('m1', 'Draw the shop'), text('t1', 0, 'Looking around first.'), ...tool('t1', 'c1'), text('t1', 1, 'Here it is.'), ...ended('t1', 22_000)]);
    const other = conversationOf([...sent('m1', 'Count the till'), text('t1', 0, 'Counting.'), ...tool('t1', 'c1'), text('t1', 1, 'Forty.'), ...ended('t1', 9_000)]);
    const draw = (id: string) => (
      <ToastProvider>
        <MessagesTimeline conversationId={id} conversation={id === 'c1' ? shop : other} pending={[]} loading={false} endInset={0} hideEmpty={false} onShowScrollToEndChange={() => undefined} />
      </ToastProvider>
    );
    const view = render(draw('c1'));
    fireEvent.click(page().getByRole('button', { name: 'Worked for 22s' }));
    expect(page().getByText('Looking around first.')).not.toBeNull();
    // Where the reader is, and what they opened, is written down once the view has settled.
    await settle(150);

    view.rerender(draw('c2'));
    expect(page().getByRole('button', { name: 'Worked for 9s' }).getAttribute('aria-expanded')).toBe('false');
    expect(page().queryByText('Counting.')).toBeNull();

    view.rerender(draw('c1'));
    expect(page().getByRole('button', { name: 'Worked for 22s' }).getAttribute('aria-expanded')).toBe('true');
    expect(page().getByText('Looking around first.')).not.toBeNull();
  });
});

describe('a quote link', () => {
  // The test DOM lays nothing out and paints no highlights: each quoted line stands 20px tall, and the highlights are a map.
  const restore: (() => void)[] = [];
  function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
    const was = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { configurable: true, writable: true, value });
    restore.push(() => (was ? Object.defineProperty(target, key, was) : delete target[key]));
  }
  beforeAll(() => {
    const rect = (): DOMRect => ({ x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 20, width: 320, height: 20, toJSON: () => ({}) });
    stub(Range.prototype, 'getBoundingClientRect', rect);
    stub(Element.prototype, 'getBoundingClientRect', rect);
    const clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    restore.push(() => (clientHeight ? Object.defineProperty(HTMLElement.prototype, 'clientHeight', clientHeight) : delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight));
    stub(HTMLElement.prototype, 'animate', (() => ({ currentTime: 0, finished: new Promise(() => {}), cancel: () => {} })) as unknown as HTMLElement['animate']);
    stub(globalThis as { Highlight?: unknown }, 'Highlight', class { add() {} });
    stub(globalThis as { CSS?: unknown }, 'CSS', { highlights: new Map() });
  });
  afterAll(() => restore.splice(0).reverse().forEach((undo) => undo()));
  afterEach(() => window.history.replaceState(null, '', '/'));

  test('moves focus to the quoted answer so screen readers follow it', async () => {
    const quote: Quote = { version: 1, conversationId: 'c1', messageId: 't1:0', text: 'cited answer', start: 4, end: 16, prefix: 'the ', suffix: '' };
    window.history.replaceState(null, '', quoteAddress(quote));
    show([...sent('m1', 'A question'), text('t1', 0, 'the cited answer'), ...ended('t1', 900)]);
    // The reveal waits a frame for the rows to draw.
    await settle(50);
    const cited = document.querySelector('[data-citation-highlighted]');
    expect(cited?.textContent).toContain('the cited answer');
    expect(cited?.contains(document.activeElement)).toBe(true);
  });
});
