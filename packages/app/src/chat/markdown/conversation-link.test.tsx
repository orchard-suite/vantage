// upstream: t3code apps/web/src/components/chat/MarkdownThreadLink.browser.test.tsx@67bcb9f534a8b47e70216b15a085c615296f94b3
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { SPROUT_API, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { page } from '../testing/page.ts';
import { conversationLinkKey, MarkdownConversationLink } from './conversation-link.tsx';

withDom();

const summary = (over: Partial<ConversationSummary> = {}): ConversationSummary => ({ id: 'older-thread', title: 'Older essay', state: 'done', model: 'harbor-large', mode: 'default', createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z', seq: 0, ...over });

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
  test('resolves an unloaded conversation with its title and the correct destination', async () => {
    const { client } = draw();
    const pending = page().getByRole('link', { name: 'Conversation, Conversation' });
    expect(pending.getAttribute('href')).toBe('/sprout/older-thread');
    expect(hub.asked).toEqual([`${SPROUT_API}/older-thread`]);

    // The hub cannot be reached: the link stays, with the words it had.
    await hub.answer(500, { error: 'offline' });
    expect(client.getQueryState(conversationLinkKey('older-thread'))?.status).toBe('error');
    expect(page().getByRole('link', { name: 'Conversation, Conversation' })).toBeTruthy();

    await act(async () => void client.refetchQueries({ queryKey: conversationLinkKey('older-thread') }));
    await hub.answer(200, summary());
    const link = page().getByRole('link', { name: 'Conversation, Older essay' });
    expect(link.getAttribute('href')).toBe('/sprout/older-thread');
    // No target: the app's own router takes the click and opens the conversation in place.
    expect(link.hasAttribute('target')).toBe(false);
    expect(link.getAttribute('data-markdown-copy')).toBe('[Older essay](https://hub.example/sprout/older-thread)');
  });

  test("shows the link's own words until the title is in, and when the title is empty", async () => {
    draw('the plan');
    expect(page().getByRole('link', { name: 'Conversation, the plan' })).toBeTruthy();
    await hub.answer(200, summary({ title: '  ' }));
    expect(page().getByRole('link', { name: 'Conversation, the plan' })).toBeTruthy();
  });

  test('a conversation that is gone, or is not theirs, says so and is no link', async () => {
    draw();
    await hub.answer(404, { error: 'not found' });
    // The answer draws on a later turn of the page, later still on a busy machine.
    expect(await page().findByText('Conversation no longer available')).toBeTruthy();
    expect(page().queryByRole('link')).toBeNull();
  });
});
