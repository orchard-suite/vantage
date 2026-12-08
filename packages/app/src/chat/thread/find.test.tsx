// upstream: t3code thread.find@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * Find in the conversation, as T3's find bar and store behave: the find key
 * opens the bar on the conversation, the count follows the words, Enter and
 * Shift and Enter step through the matches, and Escape closes it.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { isMac } from '../composer/dispatch.ts';
import { page, settle } from '../testing/page.ts';
import { promptBox } from '../testing/prompt-box.ts';
import { events } from '../testing/stream.ts';
import { FRAME, mount } from './chat-view.testing.tsx';

withDom();
afterEach(async () => {
  cleanup();
  await settle();
});

const mod = (): { metaKey: true } | { ctrlKey: true } => (isMac() ? { metaKey: true } : { ctrlKey: true });

async function answered() {
  const m = mount({ id: 'c1' });
  m.f.last().sends(...events([{ kind: 'sent', id: 'm0', text: 'Draw the harbor' }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'text', turn: 't1', block: 0, delta: 'The harbor has a dock. The harbor has a till.' }, { kind: 'state', state: 'done' }]));
  await settle(FRAME);
  return m;
}

const findBox = (): HTMLInputElement => page().getByRole('searchbox', { name: 'Find in conversation' }) as HTMLInputElement;
const count = (): string | null => findBox().parentElement?.querySelector('[aria-hidden]')?.textContent ?? null;

async function openFind(): Promise<void> {
  const box = promptBox();
  box.focus();
  await act(async () => void fireEvent.keyDown(box, { key: 'f', code: 'KeyF', ...mod() }));
  await settle(FRAME);
}

async function search(words: string): Promise<void> {
  await act(async () => void fireEvent.change(findBox(), { target: { value: words } }));
  await settle(FRAME);
}

describe('find in the conversation', () => {
  test('the find key opens the bar with focus in it', async () => {
    await answered();
    expect(page().queryByRole('search')).toBeNull();
    await openFind();
    expect(document.activeElement).toBe(findBox());
  });

  test('the count follows the words, across what was asked and what was answered', async () => {
    await answered();
    await openFind();
    await search('harbor');
    expect(count()).toBe('1/3');
    await search('quay');
    expect(count()).toBe('0/0');
    expect(page().getByRole('button', { name: 'Next match' }).hasAttribute('disabled')).toBe(true);
  });

  test('Enter steps to the next match and Shift and Enter back, going round at either end', async () => {
    await answered();
    await openFind();
    await search('harbor');
    await act(async () => void fireEvent.keyDown(findBox(), { key: 'Enter' }));
    expect(count()).toBe('2/3');
    await act(async () => void fireEvent.keyDown(findBox(), { key: 'Enter', shiftKey: true }));
    await act(async () => void fireEvent.keyDown(findBox(), { key: 'Enter', shiftKey: true }));
    expect(count()).toBe('3/3');
  });

  test('Escape closes the bar', async () => {
    await answered();
    await openFind();
    await search('harbor');
    await act(async () => void fireEvent.keyDown(findBox(), { key: 'Escape', code: 'Escape' }));
    await settle(FRAME);
    expect(page().queryByRole('search')).toBeNull();
  });
});
