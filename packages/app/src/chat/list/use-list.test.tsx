/**
 * The conversation list's live stream. A browser gives one host six
 * connections over HTTP/1.1, so a stream for every list on screen left a
 * page with the dock open none to ask with, and every request after waited.
 */
import { withDom } from '../../testing/dom.ts';
import { beforeAll, describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useConversationList } from './use-list.ts';

withDom();

const opened: CountedSource[] = [];
class CountedSource {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly readyState = 0;
  closed = false;
  constructor() {
    opened.push(this);
  }
  addEventListener(): void {}
  close(): void {
    this.closed = true;
  }
}
beforeAll(() => {
  (globalThis as { EventSource?: unknown }).EventSource = CountedSource;
});

function List() {
  useConversationList();
  return null;
}

describe('the conversation list stream', () => {
  test('every list on screen shares one stream, which closes when the last list goes', () => {
    const v = render(
      <QueryClientProvider client={new QueryClient()}>
        <List />
        <List />
        <List />
      </QueryClientProvider>,
    );
    expect(opened.length).toBe(1);
    v.unmount();
    expect(opened[0]!.closed).toBe(true);
  });
});
