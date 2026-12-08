// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { page } from '../testing/page.ts';
import { SPROUT_API, SPROUT_SEARCH_API } from '../../../../hub/src/sprout/contract.ts';
import { settle, wire } from '../../testing/wire.ts';
import { at, draw, LIST, rowOf, seen, waitFor, writes, withList } from './conversation-list.testing.tsx';

withList();
import { selection } from './selection.ts';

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
    // A yes or no: a failed check that prints an element costs seconds on a slow machine, and the undo notice lasts five.
    await waitFor(() => expect(document.querySelector(`[data-conversation="till"]`) === null).toBe(true));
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
    expect(seen.sent.some((s) => s.url === `${SPROUT_SEARCH_API}?q=receipts`)).toBe(true);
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
    expect(seen.opened).toEqual(['dock']);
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
    expect(seen.opened).toEqual(['till']);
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
