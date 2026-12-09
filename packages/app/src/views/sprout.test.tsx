import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { isMac } from '../chat/composer/dispatch.ts';
import { LIST_OPEN_STORAGE_KEY } from '../chat/keys/use-page-shell.ts';
import { page } from '../chat/testing/page.ts';
import { drawIn } from '../testing/frame.tsx';
import { viewKey } from './index.tsx';
import { conversationAt, SproutView } from './sprout.tsx';

withDom();
afterEach(() => localStorage.removeItem(LIST_OPEN_STORAGE_KEY));

describe("Sprout's page", () => {
  test('the address names the conversation shown, and the new chat names none', () => {
    expect(conversationAt('/sprout')).toBeNull();
    expect(conversationAt('/sprout/')).toBeNull();
    expect(conversationAt('/sprout/c1')).toBe('c1');
    expect(conversationAt('/sprout/c%201?from=desk#end')).toBe('c 1');
    expect(conversationAt('/w/shop')).toBeNull();
  });

  test('its view stays mounted between its addresses, where every other page starts fresh', () => {
    expect(viewKey('sprout', '/sprout')).toBe(viewKey('sprout', '/sprout/c1'));
    expect(viewKey('desk', '/')).not.toBe(viewKey('desk', '/w/shop'));
  });

  test('at its own address it draws the new chat, and says when the hub has no model', () => {
    drawIn(<SproutView view={{ kind: 'sprout', configured: false, keeping: 'Your conversations are private.' }} />);
    expect(page().getByRole('heading', { name: 'What should we work on?' })).not.toBeNull();
    expect(page().queryByRole('textbox', { name: 'Message Sprout' })).toBeNull();
    expect(page().getByText('Sprout has no model to talk to yet')).not.toBeNull();
  });

  test('Command or Control with B hides the list and shows it again, and the page keeps the choice', async () => {
    drawIn(<SproutView view={{ kind: 'sprout', configured: false, keeping: 'Your conversations are private.' }} />);
    const list = (): HTMLElement => {
      const found = document.querySelector<HTMLElement>('[data-workspace-area="sidebar"]');
      if (!found) throw new Error('the page has no list');
      return found;
    };
    const toggle = () => act(() => void fireEvent.keyDown(window, { key: 'b', code: 'KeyB', ...(isMac() ? { metaKey: true } : { ctrlKey: true }) }));
    expect(list().hidden).toBe(false);
    await toggle();
    expect(list().hidden).toBe(true);
    expect(localStorage.getItem(LIST_OPEN_STORAGE_KEY)).toBe('false');
    await toggle();
    expect(list().hidden).toBe(false);
  });
});
