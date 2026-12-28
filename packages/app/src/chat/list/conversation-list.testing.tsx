/**
 * The conversation list, drawn for a test: a list of five on the wire, the
 * moves it makes, and the writes it sends.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, expect } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { SPROUT_API, SPROUT_SEARCH_API, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { settle, withWire, wire, type Sent } from '../../testing/wire.ts';
import { page } from '../testing/page.ts';
import { ConversationList } from './conversation-list.tsx';
import { selection } from './selection.ts';
import { undoStore } from './use-list.ts';

/** The one instant every time here is counted from, so two rows made with the same minutes hold the same time and the order between them never turns on the clock. */
const NOW = Date.now();
export const at = (minutesAgo: number): string => new Date(NOW - minutesAgo * 60_000).toISOString();
export const ahead = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();

export const c = (id: string, title: string, over: Partial<ConversationSummary> = {}): ConversationSummary => ({ id, title, state: 'done', model: 'harbor-large', host: 'sandbox', createdAt: at(600), updatedAt: at(60), seq: 0, ...over });

export const LIST = [
  c('dock', 'Dock schedule', { pinnedAt: at(300) }),
  c('shop', 'Shop opening hours', { sentAt: at(5), visitedAt: at(1) }),
  c('till', 'Till receipts', { sentAt: at(30) }),
  c('lantern', 'Lantern repair', { snoozedUntil: ahead(120), snoozedAt: at(10) }),
  c('harbor', 'Harbor fees', { settledAt: at(20) }),
];

/** What the list sent and where it moved, since the test began. */
export const seen: { sent: Sent[]; opened: Array<string | null> } = { sent: [], opened: [] };

/** The browser, the wire, and a fresh list for each test. A test file calls it, so its hooks bind to that file. */
export function withList(): void {
  withDom();
  withWire();
  beforeEach(() => {
    selection.clear();
    undoStore.expire();
    seen.opened = [];
    seen.sent = wire((url) => {
      if (url.startsWith(SPROUT_SEARCH_API)) return { matches: [{ id: 'till', source: 'assistant', snippet: 'the receipts from the dock' }] };
      if (url === SPROUT_API) return { configured: true, conversations: LIST };
      return {};
    });
  });
  afterEach(() => selection.clear());
}

export async function draw(openId: string | null = 'shop') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ConversationList openId={openId} onOpen={(id) => seen.opened.push(id)} onNew={() => seen.opened.push(null)} onToday={() => seen.opened.push('today')} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(page().getByText('Shop opening hours')).toBeTruthy());
}

/** Draws what the page does until `check` holds; the hub's answers land outside React's own turn. */
export async function waitFor(check: () => void, tries = 50): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      check();
      return;
    } catch (error) {
      if (i >= tries) throw error;
      await settle();
    }
  }
}

export const rowOf = (id: string): HTMLElement => document.querySelector(`[data-conversation="${id}"] a`)!;
export const writes = () => seen.sent.filter((s) => s.method !== 'GET');

