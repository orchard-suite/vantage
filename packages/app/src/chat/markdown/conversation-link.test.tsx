// upstream: t3code apps/web/src/components/chat/MarkdownThreadLink.browser.test.tsx@67bcb9f534a8b47e70216b15a085c615296f94b3
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { page } from '../testing/page.ts';
import { MarkdownConversationLink } from './conversation-link.tsx';

withDom();

/** The hub, answering each read of a conversation when the test says so. */
interface Hub {
  readonly asked: string[];
  /** Answers the read that waits, and draws what the answer changed. */
  answer(status: number, body: unknown): Promise<void>;
}

/** Long enough for an answer to be read and handed to the page. */
const ANSWER_MS = 20;

let realFetch: typeof fetch;
let hub: Hub;

beforeEach(() => {
  realFetch = globalThis.fetch;
  const asked: string[] = [];
  let waiting: ((response: Response) => void) | null = null;
  globalThis.fetch = ((input: RequestInfo | URL) => {
    asked.push(String(input));
    return new Promise<Response>((answer) => (waiting = answer));
  }) as typeof fetch;
  hub = {
    asked,
    answer: (status, body) =>
      act(async () => {
        waiting?.(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
        waiting = null;
        await new Promise((done) => setTimeout(done, ANSWER_MS));
      }),
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

function draw(label: string | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MarkdownConversationLink id="older-thread" href="/sprout/older-thread" label={label} />
    </QueryClientProvider>,
  );
  return { ...view, client };
}

describe('a link to a conversation', () => {

  test('a conversation that is gone, or is not theirs, says so and is no link', async () => {
    draw();
    await hub.answer(404, { error: 'not found' });
    // The answer draws on a later turn of the page, later still on a busy machine.
    expect(await page().findByText('Conversation no longer available')).toBeTruthy();
    expect(page().queryByRole('link')).toBeNull();
  });
});
