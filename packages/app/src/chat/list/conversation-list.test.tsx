// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, within } from '@testing-library/react';
import { SPROUT_API, SPROUT_SEARCH_API, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { settle, withWire, wire, type Sent } from '../../testing/wire.ts';
import { page } from '../testing/page.ts';
import { ConversationList } from './conversation-list.tsx';
import { selection } from './selection.ts';
import { undoStore } from './use-list.ts';

withDom();
withWire();

const at = (minutesAgo: number): string => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const ahead = (minutes: number): string => new Date(Date.now() + minutes * 60_000).toISOString();

const c = (id: string, title: string, over: Partial<ConversationSummary> = {}): ConversationSummary => ({ id, title, state: 'done', model: 'harbor-large', mode: 'default', createdAt: at(600), updatedAt: at(60), seq: 0, ...over });

const LIST = [
  c('dock', 'Dock schedule', { pinnedAt: at(300) }),
  c('shop', 'Shop opening hours', { sentAt: at(5), visitedAt: at(1) }),
  c('till', 'Till receipts', { sentAt: at(30) }),
  c('lantern', 'Lantern repair', { snoozedUntil: ahead(120), snoozedAt: at(10) }),
  c('harbor', 'Harbor fees', { settledAt: at(20) }),
];

let sent: Sent[];
let opened: Array<string | null>;

beforeEach(() => {
  selection.clear();
  undoStore.expire();
  opened = [];
  sent = wire((url) => {
    if (url.startsWith(SPROUT_SEARCH_API)) return { matches: [{ id: 'till', source: 'assistant', snippet: 'the receipts from the dock' }] };
    if (url === SPROUT_API) return { configured: true, conversations: LIST };
    return {};
  });
});
afterEach(() => selection.clear());

async function draw(openId: string | null = 'shop') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ConversationList openId={openId} onOpen={(id) => opened.push(id)} onNew={() => opened.push(null)} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(page().getByText('Shop opening hours')).toBeTruthy());
}

/** Draws what the page does until `check` holds; the hub's answers land outside React's own turn. */
async function waitFor(check: () => void, tries = 50): Promise<void> {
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

const rowOf = (id: string): HTMLElement => document.querySelector(`[data-conversation="${id}"] a`)!;
const writes = () => sent.filter((s) => s.method !== 'GET');

describe('the conversation list', () => {
  test('pinned first, then the rest newest first, the snoozed and settled on closed shelves', async () => {
    await draw();
    const shown = [...document.querySelectorAll('[data-conversation]')].map((e) => e.getAttribute('data-conversation'));
    expect(shown).toEqual(['dock', 'shop', 'till']);
    expect(page().getByText('Pinned')).toBeTruthy();
    fireEvent.click(page().getByRole('button', { name: /Snoozed/ }));
    fireEvent.click(page().getByRole('button', { name: /Settled/ }));
    const all = [...document.querySelectorAll('[data-conversation]')].map((e) => e.getAttribute('data-section'));
    expect(all).toEqual(['pinned', 'active', 'active', 'snoozed', 'settled']);
  });

  test('settling a row sends it to the shelf and offers to undo it', async () => {
    await draw();
    fireEvent.click(within(document.querySelector('[data-conversation="till"]')!).getByRole('button', { name: 'Settle' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({ url: `${SPROUT_API}/till`, method: 'PATCH', body: { settled: true, pinned: false, activeKey: null, snoozedUntil: null } });
    await waitFor(() => expect(document.querySelector(`[data-conversation="till"]`)).toBeNull());
    await act(async () => fireEvent.click(page().getByRole('button', { name: /Undo/ })));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]!.body).toEqual({ settled: false });
  });

  test('a search shows the titles that match, then what was said, with who said it', async () => {
    await draw();
    fireEvent.change(page().getByRole('searchbox', { name: 'Search conversations' }), { target: { value: 'receipts' } });
    await waitFor(() => expect(page().getByText('Sprout:')).toBeTruthy());
    const shown = [...document.querySelectorAll('[data-conversation]')].map((e) => e.getAttribute('data-conversation'));
    expect(shown).toEqual(['till']);
    expect(sent.some((s) => s.url === `${SPROUT_SEARCH_API}?q=receipts`)).toBe(true);
  });

  test('Cmd-click selects, and the menu acts on every selected row', async () => {
    await draw();
    fireEvent.click(rowOf('till'), { metaKey: true });
    expect([...selection.getState().selected].sort()).toEqual(['shop', 'till']);
    fireEvent.contextMenu(rowOf('till'), { clientX: 40, clientY: 80 });
    await waitFor(() => expect(page().getByRole('menuitem', { name: 'Mark unread (2)' })).toBeTruthy());
    fireEvent.click(page().getByRole('menuitem', { name: 'Mark unread (2)' }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map((w) => [w.url, w.body])).toEqual([
      [`${SPROUT_API}/shop`, { visited: 'unread' }],
      [`${SPROUT_API}/till`, { visited: 'unread' }],
    ]);
  });

  test('a plain click opens the row and clears the selection', async () => {
    await draw();
    fireEvent.click(rowOf('till'), { metaKey: true });
    fireEvent.click(rowOf('dock'));
    expect(opened).toEqual(['dock']);
    expect(selection.hasSelection()).toBe(false);
  });

  test('delete asks first, and the one on screen gives way to the next', async () => {
    await draw('shop');
    fireEvent.contextMenu(rowOf('shop'), { clientX: 40, clientY: 80 });
    await waitFor(() => expect(page().getByRole('menuitem', { name: 'Delete' })).toBeTruthy());
    fireEvent.click(page().getByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(page().getByText('Delete conversation "Shop opening hours"?')).toBeTruthy());
    expect(writes()).toHaveLength(0);
    fireEvent.click(page().getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ url: `${SPROUT_API}/shop`, method: 'DELETE' });
    expect(opened).toEqual(['till']);
  });

  test('a double click renames the row in place', async () => {
    await draw();
    fireEvent.doubleClick(rowOf('till'));
    const field = page().getByRole('textbox', { name: 'Conversation title' });
    fireEvent.change(field, { target: { value: 'Till receipts for May' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.body).toEqual({ title: 'Till receipts for May' });
  });

  test('the conversation on screen is marked seen once a turn ends after the last look', async () => {
    sent = wire((url) => (url === SPROUT_API ? { configured: true, conversations: LIST.map((x) => (x.id === 'shop' ? { ...x, visitedAt: at(50), endedAt: at(2) } : x)) } : {}));
    await draw('shop');
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({ url: `${SPROUT_API}/shop`, method: 'PATCH', body: { visited: 'now' } });
  });

  test('marking the conversation on screen unread holds until a turn ends', async () => {
    await draw('shop');
    fireEvent.contextMenu(rowOf('shop'), { clientX: 40, clientY: 80 });
    await waitFor(() => expect(page().getByRole('menuitem', { name: 'Mark unread' })).toBeTruthy());
    fireEvent.click(page().getByRole('menuitem', { name: 'Mark unread' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    await settle();
    expect(writes().map((w) => w.body)).toEqual([{ visited: 'unread' }]);
  });
});
