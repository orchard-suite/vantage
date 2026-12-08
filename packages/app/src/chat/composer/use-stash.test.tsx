// upstream: t3code apps/web/src/components/chat/useComposerStash.browser.test.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code apps/web/src/components/chat/ComposerStashMenu.browser.test.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { page } from '../testing/page.ts';
import type { Conversation } from '../state/conversation.ts';
import { promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { ChatComposer } from './chat-composer.tsx';
import { isMac } from './dispatch.ts';
import { createDraftStore } from './draft-store.ts';
import { stashEntrySnippet, stashedAgo } from './stash-menu.tsx';
import { promptStash } from './stash-store.ts';
import { isStashShortcut } from './use-stash.ts';

withDom();
afterEach(() => {
  cleanup();
  for (const entry of promptStash.entries()) promptStash.takeEntry(entry.id);
});

const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };
const mod = (): { metaKey: boolean } | { ctrlKey: boolean } => (isMac() ? { metaKey: true } : { ctrlKey: true });
const stashKey = (target: Element = promptBox()) => act(async () => void fireEvent.keyDown(target, { key: 's', ...mod() }));
const stashed = () => promptStash.entries().map((entry) => entry.prompt);
const drawer = () => page().queryByRole('list', { name: 'Stashed prompts' });

function box(props: { readonly editingQueued?: boolean; readonly onMoveQueuedToStash?: () => Promise<boolean> } = {}) {
  return render(
    <ChatComposer draftKey="c1" conversation={conversation} configured roomy={false} mode="default" onMode={() => undefined} onSend={() => true} onStop={() => undefined} onForceStop={async () => undefined} drafts={createDraftStore()} editingQueued={props.editingQueued ?? false} onSteerQueued={() => false} onEditLatestQueued={() => false} {...(props.onMoveQueuedToStash ? { onMoveQueuedToStash: props.onMoveQueuedToStash } : {})} />,
  );
}

describe('the stash shortcut', () => {
  test('is Mod+S alone', () => {
    expect(isStashShortcut({ key: 's', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }, true)).toBe(true);
    expect(isStashShortcut({ key: 's', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }, false)).toBe(true);
    expect(isStashShortcut({ key: 'S', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false }, true)).toBe(false);
    expect(isStashShortcut({ key: 's', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }, true)).toBe(false);
  });
});

describe('stashing the draft', () => {
  test('restores a stashed code fragment with its first-line indentation', async () => {
    box();
    const original = '    if ready:\n        print("go")';
    await typeInto(original);
    await stashKey();
    expect(stashed()).toEqual([original]);
    await waitFor(() => expect(promptValue()).toBe(''));
    expect(page().getByRole('button', { name: 'Stashed prompts: 1. Open stash.' })).toBeTruthy();

    // An empty box and one stashed draft: the same key brings it back.
    await stashKey();
    expect(stashed()).toEqual([]);
    await waitFor(() => expect(promptValue()).toBe(original));
  });

  test('keeps the space that makes a last mention a chip', async () => {
    box();
    await typeInto('look at @SHOP-12 ');
    await stashKey();
    expect(stashed()).toEqual(['look at @SHOP-12 ']);
  });

  test('moves an edited queued message to the stash and ends the edit', async () => {
    const moves: string[] = [];
    box({ editingQueued: true, onMoveQueuedToStash: async () => (moves.push('moved'), true) });
    await typeInto('Queued follow-up, edited');
    await stashKey();
    await waitFor(() => expect(stashed()).toEqual(['Queued follow-up, edited']));
    expect(moves).toEqual(['moved']);
  });

  test('a queued message the queue keeps stays out of the stash', async () => {
    box({ editingQueued: true, onMoveQueuedToStash: async () => false });
    await typeInto('Still queued');
    await stashKey();
    expect(stashed()).toEqual([]);
    expect(promptValue()).toBe('Still queued');
  });

  test('leaves the draft alone on Mod+S from a field outside the box', async () => {
    box();
    await typeInto('Unsent draft');
    const search = document.body.appendChild(document.createElement('input'));
    await stashKey(search);
    expect(stashed()).toEqual([]);
    expect(promptValue()).toBe('Unsent draft');
    search.remove();
  });
});

describe('the stash drawer', () => {
  const seed = () => {
    for (const id of ['second', 'first']) promptStash.stashEntry({ id, createdAt: '2026-10-01T00:00:00.000Z', prompt: `${id} prompt` });
  };

  test('restores the highlighted prompt on Enter from the stash badge', async () => {
    seed();
    box();
    await typeInto('Unsent draft');
    const badge = page().getByRole('button', { name: /Open stash/ });
    act(() => badge.focus());
    await act(async () => void fireEvent.click(badge));
    expect(drawer()).not.toBeNull();
    // The drawer takes the badge's place, so the keys land on the page.
    const focused = () => (document.activeElement?.isConnected ? document.activeElement : document.body);
    await act(async () => void fireEvent.keyDown(focused(), { key: 'ArrowDown' }));
    await act(async () => void fireEvent.keyDown(focused(), { key: 'Enter' }));
    await waitFor(() => expect(promptValue()).toBe('Unsent draft\n\nsecond prompt'));
    expect(drawer()).toBeNull();
    expect(stashed()).toEqual(['first prompt']);
  });

  test('ignores Shift and Alt on Mod+Backspace while still deleting on plain Mod+Backspace', async () => {
    seed();
    box();
    await act(async () => void fireEvent.click(page().getByRole('button', { name: /Open stash/ })));
    const editor = promptBox();
    for (const chord of [{ shiftKey: true }, { altKey: true }]) {
      await act(async () => void fireEvent.keyDown(editor, { key: 'Backspace', ...mod(), ...chord }));
      expect(stashed()).toEqual(['first prompt', 'second prompt']);
    }
    await act(async () => void fireEvent.keyDown(editor, { key: 'Backspace', ...mod() }));
    expect(stashed()).toEqual(['second prompt']);
    await act(async () => void fireEvent.keyDown(editor, { key: 'Backspace', ...mod() }));
    expect(stashed()).toEqual([]);
    expect(drawer()).toBeNull();
  });

  test('Escape closes the drawer', async () => {
    seed();
    box();
    await act(async () => void fireEvent.click(page().getByRole('button', { name: /Open stash/ })));
    await act(async () => void fireEvent.keyDown(promptBox(), { key: 'Escape' }));
    expect(drawer()).toBeNull();
    expect(stashed()).toHaveLength(2);
  });
});

describe('a stashed line', () => {
  test('shows mentions by their addresses and cuts a long draft', () => {
    expect(stashEntrySnippet({ id: 'a', createdAt: '', prompt: 'Compare  @SHOP-12\nwith it' })).toBe('Compare @SHOP-12 with it');
    expect(stashEntrySnippet({ id: 'b', createdAt: '', prompt: '   ' })).toBe('(empty)');
    expect(stashEntrySnippet({ id: 'c', createdAt: '', prompt: 'x'.repeat(200) })).toBe(`${'x'.repeat(90)}…`);
  });

  test('says how long ago it was stashed', () => {
    const now = Date.parse('2026-10-01T01:00:00.000Z');
    expect(stashedAgo('2026-10-01T00:55:00.000Z', now)).toBe(new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' }).format(-5, 'minute'));
  });
});
