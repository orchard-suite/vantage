// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The conversation's details card, as T3's details card behaves: inline it
 * shows until closed, as a popover it reopens after a normal close, its
 * key and its toggle show and hide it, a right click chooses what shows,
 * an emptied card offers to refill itself, and a block moves by its grip.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SPROUT_API } from '../../../../hub/src/sprout/contract.ts';
import { settle, wire, withWire } from '../../testing/wire.ts';
import { LIST_KEY } from '../list/use-list.ts';
import { emptyConversation, type Conversation } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { summary } from '../thread/chat-view.testing.tsx';
import { createDetailsHandle, ThreadDetailsToggle, type DetailsCanvas } from './details-card.tsx';
import { resolveThreadDetailsOrder } from './details-items.ts';
import { ThreadDetailsPanel } from './details-panel.tsx';
import { getThreadDetailsSettings, resetThreadDetailsForTests, setThreadDetailsOpen, threadDetailsOpen, updateThreadDetailsSettings } from './details-settings.ts';
import { useThreadDetails } from './use-thread-details.tsx';

withDom();
withWire();

const INLINE: DetailsCanvas = { placement: { x: 900, right: 12, width: 280, y: 12, height: 600 }, mode: 'inline', height: 624, laneEndInset: 0 };
const POPOVER: DetailsCanvas = { placement: null, mode: 'popover', height: 624, laneEndInset: 0 };

const LIST = [summary({ id: 'c1', title: 'Shop opening hours' }), summary({ id: 'c0', title: 'Harbor plan' }), { ...summary({ id: 'f1', title: 'Till receipts' }), forkedFrom: 'c1' }, { ...summary({ id: 's1', title: 'Why the dock', state: 'working' }), forkedFrom: 'c1', side: true }];
const ITEM = 'DOCK-12';

const withTodos: Conversation = { ...emptyConversation(), todos: [{ content: 'Read the till', status: 'completed', activeForm: 'Reading the till' }, { content: 'Fix the lantern', status: 'in_progress', activeForm: 'Fixing the lantern' }] };

beforeEach(() => {
  localStorage.clear();
  resetThreadDetailsForTests();
  wire((url) => (url === SPROUT_API ? { configured: true, conversations: LIST } : url.startsWith('/api/v1/items') ? { rows: [{ key: ITEM, title: 'Dock lights', state: 'doing', class: 'active', workspace: 'harbor' }] } : {}));
});
afterEach(async () => {
  cleanup();
  await settle();
});

function draw(canvas: DetailsCanvas, conversation: Conversation | undefined = withTodos, onOpen: (id: string) => void = () => undefined) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(LIST_KEY, { configured: true, conversations: LIST });
  const handle = createDetailsHandle();
  render(
    <QueryClientProvider client={client}>
      <ThreadDetailsToggle conversationId="c1" mode={canvas.mode} handle={handle} shortcut={null} />
      <ThreadDetailsPanel conversationId="c1" conversation={conversation} canvas={canvas} handle={handle} onOpen={(s) => onOpen(s.id)} />
    </QueryClientProvider>,
  );
}

const card = (): HTMLElement | null => document.querySelector('[data-thread-details-card]');

describe('the details card', () => {
  test('inline it shows until closed, and its toggle closes and reopens it', async () => {
    draw(INLINE);
    await settle();
    expect(card()).not.toBeNull();
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Toggle conversation details' })));
    expect(card()).toBeNull();
    expect(threadDetailsOpen('c1', 'inline')).toBe(false);
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Toggle conversation details' })));
    expect(card()).not.toBeNull();
  });

  test('as a popover it reopens after a normal close', async () => {
    draw(POPOVER);
    expect(card()).toBeNull();
    await act(async () => setThreadDetailsOpen('c1', 'popover', true));
    await settle();
    expect(page().getByText('Till receipts')).not.toBeNull();
    await act(async () => setThreadDetailsOpen('c1', 'popover', false));
    await settle();
    await act(async () => setThreadDetailsOpen('c1', 'popover', true));
    await settle();
    expect(card()).not.toBeNull();
  });

  test('its key shows and hides it, once for a held key', async () => {
    let commands: ReturnType<typeof useThreadDetails>['commands'] | null = null;
    function Probe() {
      commands = useThreadDetails({ shown: 'c1', conversation: undefined, off: false, onOpen: () => undefined }).commands;
      return null;
    }
    render(<Probe />);
    const press = (repeat = false) => act(() => void commands!['threadPanel.toggle']!({ event: new KeyboardEvent('keydown', { repeat }) }));
    // The canvas is not measured in a test, so the card is a popover.
    await press();
    expect(threadDetailsOpen('c1', 'popover')).toBe(true);
    await press(true);
    expect(threadDetailsOpen('c1', 'popover')).toBe(true);
    await press();
    expect(threadDetailsOpen('c1', 'popover')).toBe(false);
  });

  test('shows lineage, side chats, and the changed items, and a side chat opens beside the chat', async () => {
    const changed: Conversation = { ...withTodos, entries: [{ id: 'e1', seq: 1, at: '2026-01-05T09:00:00.000Z', kind: 'tool', turn: 't1', name: 'vantage_item', input: { actions: [{ item: ITEM, move: 'doing' }] }, ended: { at: '2026-01-05T09:00:01.000Z', output: '', error: false } }] };
    const opened: string[] = [];
    draw(INLINE, changed, (id) => opened.push(id));
    await settle();
    await settle();
    expect(page().getByRole('region', { name: 'Lineage' })).not.toBeNull();
    expect(page().getByText('Till receipts')).not.toBeNull();
    expect(page().getByText('Why the dock')).not.toBeNull();
    const link = page().getByRole('link', { name: `Item ${ITEM}: Dock lights` });
    expect(link.getAttribute('href')).toBe(`/w/harbor/work/${ITEM}`);
    await act(async () => void fireEvent.click(page().getByText('Till receipts')));
    expect(opened).toEqual(['f1']);
  });

  test('a right click chooses what shows, and an emptied card offers to refill itself', async () => {
    draw(INLINE, undefined);
    await settle();
    await act(async () => void fireEvent.contextMenu(card()!));
    await act(async () => void fireEvent.click(page().getByRole('menuitemcheckbox', { name: 'Lineage' })));
    await act(async () => void fireEvent.click(page().getByRole('menuitemcheckbox', { name: 'Side chats' })));
    expect(getThreadDetailsSettings().items).toEqual({ lineage: false, sideChats: false });
    expect(page().getByText('Choose what to show')).not.toBeNull();
    await act(async () => void fireEvent.click(page().getByRole('menuitem', { name: 'Reset to default' })));
    expect(getThreadDetailsSettings().items).toEqual({});
  });

  test('a block moves by its grip with the keys, and Escape puts it back', async () => {
    updateThreadDetailsSettings({ items: { tasks: true } });
    draw(INLINE);
    await settle();
    const grip = page().getByRole('button', { name: 'Move Agent tasks' });
    await act(async () => void fireEvent.keyDown(grip, { key: ' ' }));
    expect(page().getByRole('status').textContent).toBe('Picked up Agent tasks.');
    await act(async () => void fireEvent.keyDown(grip, { key: 'Escape' }));
    expect(page().getByRole('status').textContent).toBe('Put Agent tasks back.');
    expect(getThreadDetailsSettings().order).toEqual([]);
    await act(async () => void fireEvent.keyDown(grip, { key: 'Enter' }));
    await act(async () => void fireEvent.keyDown(grip, { key: 'ArrowUp' }));
    await act(async () => void fireEvent.keyDown(grip, { key: 'Enter' }));
    expect(resolveThreadDetailsOrder(getThreadDetailsSettings())[0]).toBe('tasks');
  });
});
