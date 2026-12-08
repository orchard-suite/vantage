// upstream: t3code thread.notifications@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * The notices for conversations a person is not looking at, as T3's
 * coordinator gives them: a notice in the page while it has focus, a system
 * notification while it does not, a count on the page's icon until it has
 * focus again, and a line for a screen reader whatever the settings.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import type { ConversationList } from '../state/api.ts';
import { LIST_KEY } from '../list/use-list.ts';
import { page, settle } from '../testing/page.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { NOTIFICATION_SETTINGS_KEY, updateNotificationSettings } from './settings.ts';
import { BackgroundThreadAnnouncer, useConversationNotices } from './use-conversation-notices.tsx';

withDom();

const now = new Date().toISOString();
const c = (id: string, title: string, over: Partial<ConversationSummary> = {}): ConversationSummary => ({ id, title, state: 'working', model: 'harbor-large', mode: 'default', createdAt: now, updatedAt: now, seq: 0, ...over });

class FakeNotification extends EventTarget {
  static permission: NotificationPermission = 'granted';
  static shown: FakeNotification[] = [];
  closed = false;
  constructor(
    readonly title: string,
    readonly options: NotificationOptions,
  ) {
    super();
    FakeNotification.shown.push(this);
  }
  close() {
    this.closed = true;
  }
}

let hasFocus = true;
const opened: string[] = [];

beforeEach(() => {
  hasFocus = true;
  opened.length = 0;
  FakeNotification.shown = [];
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => hasFocus });
  Object.defineProperty(globalThis, 'Notification', { configurable: true, writable: true, value: FakeNotification });
});
afterEach(async () => {
  cleanup();
  localStorage.removeItem(NOTIFICATION_SETTINGS_KEY);
  await settle();
});

function Notices({ shown }: { readonly shown: string | null }) {
  useConversationNotices(shown, (id) => opened.push(id));
  return <BackgroundThreadAnnouncer />;
}

async function mount(list: readonly ConversationSummary[], shown: string | null = 'dock') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData<ConversationList>(LIST_KEY, { configured: true, conversations: list });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Notices shown={shown} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  await settle();
  return {
    async becomes(next: readonly ConversationSummary[]) {
      await act(async () => void client.setQueryData<ConversationList>(LIST_KEY, { configured: true, conversations: next }));
      await settle();
    },
  };
}

const spoken = (): string => document.querySelector('[aria-live="polite"].sr-only')?.textContent ?? '';

describe('notices for other conversations', () => {
  test('a conversation that finishes while another is open shows a notice in the page, which opens it', async () => {
    updateNotificationSettings({ inApp: true });
    const m = await mount([c('dock', 'Dock schedule'), c('shop', 'Shop opening hours')]);
    await m.becomes([c('dock', 'Dock schedule'), c('shop', 'Shop opening hours', { state: 'done', stateAt: now, endedAt: now })]);
    expect(page().getByText('Conversation finished')).toBeTruthy();
    await act(async () => page().getByRole('button', { name: 'Open conversation' }).click());
    expect(opened).toEqual(['shop']);
  });

  test('the open conversation gives no notice in the page', async () => {
    updateNotificationSettings({ inApp: true });
    const m = await mount([c('dock', 'Dock schedule')]);
    await m.becomes([c('dock', 'Dock schedule', { state: 'done', stateAt: now })]);
    expect(page().queryByText('Conversation finished')).toBeNull();
  });

  test('with the settings off nothing shows, but a screen reader still hears it', async () => {
    const m = await mount([c('dock', 'Dock schedule'), c('shop', 'Shop opening hours')]);
    await m.becomes([c('dock', 'Dock schedule'), c('shop', 'Shop opening hours', { state: 'waiting', stateAt: now })]);
    expect(page().queryByText('Input needed')).toBeNull();
    expect(spoken()).toBe('Needs your input: Shop opening hours');
  });

  test('while the page has no focus a system notification shows, and focus closes it', async () => {
    updateNotificationSettings({ mode: 'notifications' });
    hasFocus = false;
    const m = await mount([c('dock', 'Dock schedule'), c('shop', 'Shop opening hours')]);
    await m.becomes([c('dock', 'Dock schedule'), c('shop', 'Shop opening hours', { state: 'failed', stateAt: now })]);
    expect(FakeNotification.shown.map((n) => [n.title, n.options.body])).toEqual([['Conversation failed', 'Shop opening hours']]);
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(FakeNotification.shown[0]?.closed).toBe(true);
  });

  test('a snoozed or settled conversation stays quiet when it finishes', async () => {
    updateNotificationSettings({ inApp: true });
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const m = await mount([c('dock', 'Dock schedule'), c('shop', 'Shop opening hours', { snoozedUntil: later, snoozedAt: now }), c('till', 'Till receipts', { settledAt: now })]);
    await m.becomes([c('dock', 'Dock schedule'), c('shop', 'Shop opening hours', { snoozedUntil: later, snoozedAt: now, state: 'done', stateAt: now }), c('till', 'Till receipts', { settledAt: now, state: 'done', stateAt: now })]);
    expect(page().queryByText('Conversation finished')).toBeNull();
  });
});
