// upstream: t3code thread.right-panel@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The conversation's panel, as T3's right panel behaves: with no tab it
 * offers a side chat on its key, each side chat is a tab that closes alone
 * or with others, the panel fills the page and gives the room back, and its
 * keys show and hide it. A side chat nobody wrote in goes with its tab.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SPROUT_API, SPROUT_MODELS_API, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { settle, wire, withWire, type Sent } from '../../testing/wire.ts';
import { LIST_KEY } from '../list/use-list.ts';
import { page } from '../testing/page.ts';
import { summary } from '../thread/chat-view.testing.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { rightPanelStore } from './panel-store.ts';
import { isUnusedSideChat, panelCommands, RightPanel } from './right-panel.tsx';
import type { SideChat } from './side-chat.ts';
import type { PanelWidth } from './use-panel-width.ts';

withDom();
withWire();

/** A stream that never opens: the panel's side chats draw from what the list says. */
class QuietSource {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly readyState = 0;
  addEventListener(): void {}
  close(): void {}
}
beforeAll(() => {
  (globalThis as { EventSource?: unknown }).EventSource = QuietSource;
});

const side = (id: string, title: string, over: Partial<ConversationSummary> = {}): ConversationSummary => ({ ...summary({ id, title }), side: true, forkedFrom: 'c1', ...over });
const LIST = [summary({ id: 'c1', title: 'Shop opening hours' }), side('s1', 'Why the dock', { sentAt: '2026-01-05T09:00:00.000Z', state: 'working' }), side('s2', 'Till receipts', { sentAt: '2026-01-05T09:00:00.000Z' }), side('s3', 'Lantern repair', { sentAt: '2026-01-05T09:00:00.000Z' })];
const size: PanelWidth = { width: 480, rowRef: () => undefined, handle: { onPointerDown: () => undefined, onPointerMove: () => undefined, onPointerUp: () => undefined, onPointerCancel: () => undefined } };

let sent: Sent[] = [];
let opened: string[] = [];
const sideChat: SideChat = {
  available: true,
  disabledReason: null,
  open: async () => {
    opened.push('open');
    return true;
  },
  openDraft: () => true,
};

beforeEach(() => {
  rightPanelStore.closeAllSurfaces('c1');
  rightPanelStore.close('c1');
  opened = [];
  sent = wire((url) => (url === SPROUT_API ? { configured: true, conversations: LIST } : url.startsWith(SPROUT_MODELS_API) ? { models: [], default: 'harbor-large', reach: 'none' } : {}));
});
afterEach(async () => {
  cleanup();
  await settle();
});

function draw() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(LIST_KEY, { configured: true, conversations: LIST });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <RightPanel conversationId="c1" sideChat={sideChat} configured size={size} onFork={() => undefined} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const tabs = (): string[] => page().queryAllByRole('tab').map((t) => t.textContent ?? '');

describe('the panel', () => {
  test('is closed until asked for, and open with no tab it offers a side chat on its key', async () => {
    draw();
    expect(page().queryByLabelText('Workspace panel')).toBeNull();
    act(() => rightPanelStore.show('c1'));
    expect(page().getByText('Open a surface')).not.toBeNull();
    await act(async () => void fireEvent.keyDown(document.body, { key: 's', code: 'KeyS' }));
    expect(opened).toEqual(['open']);
  });

  test('each side chat is a tab, with a dot while it runs, and a tab opens its side chat', async () => {
    draw();
    act(() => {
      rightPanelStore.openThread('c1', 's1');
      rightPanelStore.openThread('c1', 's2');
    });
    expect(tabs()).toEqual(['Why the dock, running', 'Till receipts']);
    expect(page().getByRole('tab', { name: /Till receipts/ }).getAttribute('aria-selected')).toBe('true');
    await act(async () => void fireEvent.click(page().getByRole('tab', { name: /Why the dock/ })));
    expect(rightPanelStore.getState().c1?.activeSurfaceId).toBe('thread:s1');
    expect(page().getByRole('heading', { name: 'Why the dock' })).not.toBeNull();
  });

  test('a middle click closes a tab, and the menu closes the others, the ones to the right, or all', async () => {
    draw();
    act(() => {
      for (const id of ['s1', 's2', 's3']) rightPanelStore.openThread('c1', id);
    });
    const tabOf = (name: RegExp): HTMLElement => page().getByRole('tab', { name }).parentElement!;
    await act(async () => void fireEvent(tabOf(/Lantern/), new MouseEvent('auxclick', { bubbles: true, button: 1 })));
    expect(tabs()).toEqual(['Why the dock, running', 'Till receipts']);
    await act(async () => void fireEvent.contextMenu(tabOf(/Why the dock/)));
    await act(async () => void fireEvent.click(page().getByRole('menuitem', { name: 'Close to the right' })));
    expect(tabs()).toEqual(['Why the dock, running']);
    // The panel closes with its last tab.
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Close Why the dock' })));
    expect(rightPanelStore.getState().c1?.open ?? false).toBe(false);
  });

  test('it fills the page and gives the room back, and its close button closes it', async () => {
    draw();
    act(() => rightPanelStore.openThread('c1', 's2'));
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Maximize panel' })));
    expect(rightPanelStore.getState().c1?.maximized).toBe(true);
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Restore panel size' })));
    expect(rightPanelStore.getState().c1?.maximized).toBe(false);
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Close panel' })));
    expect(page().queryByLabelText('Workspace panel')).toBeNull();
  });

  test('deleting a side chat asks first, then takes its tab away', async () => {
    draw();
    act(() => rightPanelStore.openThread('c1', 's2'));
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Delete side chat' })));
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Delete' })));
    await settle();
    expect(sent.filter((s) => s.method === 'DELETE').map((s) => s.url)).toEqual([`${SPROUT_API}/s2`]);
    expect(tabs()).toEqual([]);
  });
});

describe('the panel keys', () => {
  const press = (command: 'rightPanel.toggle' | 'rightPanel.toggleMaximized', repeat = false) => panelCommands('c1')[command]!({ event: new KeyboardEvent('keydown', { repeat }) });

  test('the toggle shows and hides the panel, once for a held key', () => {
    press('rightPanel.toggle');
    expect(rightPanelStore.getState().c1?.open).toBe(true);
    press('rightPanel.toggle', true);
    expect(rightPanelStore.getState().c1?.open).toBe(true);
    press('rightPanel.toggle');
    expect(rightPanelStore.getState().c1?.open ?? false).toBe(false);
  });

  test('maximize opens a closed panel straight into the whole page', () => {
    press('rightPanel.toggleMaximized');
    expect(rightPanelStore.getState().c1).toMatchObject({ open: true, maximized: true });
    press('rightPanel.toggleMaximized');
    expect(rightPanelStore.getState().c1).toMatchObject({ open: true, maximized: false });
  });

  test('the new chat has no panel, so its keys let the press through', () => {
    expect(panelCommands(null)['rightPanel.toggle']!({ event: new KeyboardEvent('keydown') })).toBe(false);
  });
});

describe('a side chat nobody wrote in', () => {
  const live = (kinds: string[]) => ({ stream: 'live', loading: false, conversation: { entries: kinds.map((kind) => ({ kind })) } });

  test('goes with its tab only when the page knows for sure nothing was said in it', () => {
    expect(isUnusedSideChat(side('s9', 'Draft'), live([]))).toBe(true);
    expect(isUnusedSideChat(side('s9', 'Draft', { sentAt: '2026-01-05T09:00:00.000Z' }), live([]))).toBe(false);
    expect(isUnusedSideChat(side('s9', 'Draft'), live(['message']))).toBe(false);
    expect(isUnusedSideChat(side('s9', 'Draft'), { ...live([]), stream: 'opening' })).toBe(false);
    expect(isUnusedSideChat(summary({ id: 'c2' }), live([]))).toBe(false);
  });
});
