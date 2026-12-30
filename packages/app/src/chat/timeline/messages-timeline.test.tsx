import { withDom } from '../../testing/dom.ts';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render } from '@testing-library/react';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { LIST_KEY } from '../list/use-list.ts';
import { page, settle } from '../testing/page.ts';
import { conversationOf } from '../testing/stream.ts';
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

describe('the conversation as rows', () => {

  test('a conversation opens with what the reader had opened when they left it', async () => {
    const shop = conversationOf([...sent('m1', 'Draw the shop'), text('t1', 0, 'Looking around first.'), ...tool('t1', 'c1'), text('t1', 1, 'Here it is.'), ...ended('t1', 22_000)]);
    const other = conversationOf([...sent('m1', 'Count the till'), text('t1', 0, 'Counting.'), ...tool('t1', 'c1'), text('t1', 1, 'Forty.'), ...ended('t1', 9_000)]);
    const client = new QueryClient();
    client.setQueryData(LIST_KEY, { configured: true, conversations: [] });
    const draw = (id: string) => (
      <QueryClientProvider client={client}>
        <ToastProvider>
          <MessagesTimeline conversationId={id} conversation={id === 'c1' ? shop : other} pending={[]} loading={false} endInset={0} hideEmpty={false} onShowScrollToEndChange={() => undefined} />
        </ToastProvider>
      </QueryClientProvider>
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

