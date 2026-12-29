// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { page } from '../testing/page.ts';
import { SPROUT_API } from '../../../../hub/src/sprout/contract.ts';
import { settle, wire } from '../../testing/wire.ts';
import { at, draw, LIST, rowOf, seen, waitFor, writes, withList } from './conversation-list.testing.tsx';

withList();
import { composerDrafts, NEW_CHAT_DRAFT_KEY } from '../composer/draft-store.ts';
import { selection } from './selection.ts';

describe('the conversation list', () => {
  test('pinned first, then what is done before the quiet, the snoozed and settled on closed shelves', async () => {
    await draw();
    const shown = [...document.querySelectorAll('[data-conversation]')].map((e) => e.getAttribute('data-conversation'));
    expect(shown).toEqual(['dock', 'shop', 'till']);
    expect(page().getByText('Pinned')).toBeTruthy();
    fireEvent.click(page().getByRole('button', { name: /Snoozed/ }));
    fireEvent.click(page().getByRole('button', { name: /Settled/ }));
    const all = [...document.querySelectorAll('[data-conversation]')].map((e) => e.getAttribute('data-section'));
    expect(all).toEqual(['pinned', 'active', 'active', 'snoozed', 'settled']);
  });

  test("the chief of staff's place opens today's chat before its first message, and an item's key stays off its row until a search", async () => {
    seen.sent = wire((url) => (url === SPROUT_API ? { configured: true, conversations: [...LIST, { ...LIST[2]!, id: 'quay', title: 'SHOP-12: Paint the quay' }] } : { matches: [] }));
    await draw();
    fireEvent.click(page().getByRole('button', { name: /Chief of staff/ }));
    expect(seen.opened).toEqual(['today']);
    expect(page().getByText('Paint the quay')).toBeTruthy();
    fireEvent.change(page().getByRole('searchbox'), { target: { value: 'SHOP-12' } });
    await waitFor(() => expect(document.querySelector('[data-conversation="quay"]')?.textContent).toContain('SHOP-12: Paint the quay'));
  });

  test('the plus on a space starts a chat there, and the pen asks which space first', async () => {
    const harbor = { slug: 'harbor', name: 'Harbor' };
    seen.sent = wire((url) => (url === SPROUT_API ? { configured: true, conversations: [...LIST, { ...LIST[2]!, id: 'berth', title: 'Berth plan', space: harbor }] } : {}));
    await draw();
    fireEvent.click(page().getByRole('button', { name: 'New conversation in Harbor' }));
    expect(seen.opened).toEqual([null]);
    expect(composerDrafts.read(NEW_CHAT_DRAFT_KEY).space).toBe('harbor');
    fireEvent.click(page().getByRole('button', { name: 'New conversation' }));
    expect(seen.opened).toEqual([null]);
    await waitFor(() => expect(page().getByRole('combobox', { name: 'Search spaces' })).toBeTruthy());
    fireEvent.change(page().getByRole('combobox', { name: 'Search spaces' }), { target: { value: 'no space' } });
    fireEvent.keyDown(page().getByRole('combobox', { name: 'Search spaces' }), { key: 'Enter' });
    expect(seen.opened).toEqual([null, null]);
    expect(composerDrafts.read(NEW_CHAT_DRAFT_KEY).space).toBeUndefined();
    expect(writes()).toHaveLength(0);
  });

  test('a chat moves to the space picked from its menu, and Undo puts it back in the one it was in', async () => {
    const harbor = { slug: 'harbor', name: 'Harbor' };
    seen.sent = wire((url) => (url === SPROUT_API ? { configured: true, conversations: [...LIST, { ...LIST[2]!, id: 'berth', title: 'Berth plan', space: { ...harbor, kept: true } }] } : {}));
    await draw();
    fireEvent.contextMenu(rowOf('berth'), { clientX: 40, clientY: 80 });
    await waitFor(() => expect(page().getByRole('menuitem', { name: 'Move to space…' })).toBeTruthy());
    fireEvent.click(page().getByRole('menuitem', { name: 'Move to space…' }));
    await waitFor(() => expect(page().getByRole('option', { name: /A User/ })).toBeTruthy());
    fireEvent.click(page().getByRole('option', { name: /A User/ }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    fireEvent.click(page().getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map((w) => [w.url, w.body])).toEqual([
      [`${SPROUT_API}/berth`, { space: 'me' }],
      [`${SPROUT_API}/berth`, { space: 'harbor' }],
    ]);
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
    expect(seen.opened).toEqual(['till']);
  });

  test('the conversation on screen is marked seen once a turn ends after the last look', async () => {
    seen.sent = wire((url) => (url === SPROUT_API ? { configured: true, conversations: LIST.map((x) => (x.id === 'shop' ? { ...x, visitedAt: at(50), endedAt: at(2) } : x)) } : {}));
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
