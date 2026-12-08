// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup, createEvent, fireEvent } from '@testing-library/react';
import { isMac } from '../composer/dispatch.ts';
import { KEYBINDINGS_STORAGE_KEY } from '../keys/bindings.ts';
import { saveOwnRules } from '../keys/keys.ts';
import { registerAdvanceToNext } from '../list/advance.ts';
import { settle } from '../testing/page.ts';
import { placeCaret, promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { events } from '../testing/stream.ts';
import { FRAME, mount } from './chat-view.testing.tsx';

withDom();
afterEach(async () => {
  localStorage.removeItem(KEYBINDINGS_STORAGE_KEY);
  cleanup();
  await settle();
});

/** Command on a Mac, Control elsewhere. */
const mod = (): { metaKey: true } | { ctrlKey: true } => (isMac() ? { metaKey: true } : { ctrlKey: true });
/**
 * A press in the box, focused as a person's typing leaves it. The test DOM
 * reads every Alt as AltGr, which a browser does only for the AltGr key.
 */
function press(key: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}, code = key): boolean {
  const box = promptBox();
  box.focus();
  const event = createEvent.keyDown(box, { key, code, ...mods });
  if (!(event instanceof KeyboardEvent)) throw new Error('not a key event');
  const real = event.getModifierState.bind(event);
  Object.defineProperty(event, 'getModifierState', { value: (name: string) => name !== 'AltGraph' && real(name) });
  return fireEvent(box, event);
}

async function working() {
  const m = mount({ id: 'c1' });
  m.f.last().sends(...events([{ kind: 'sent', id: 'm0', text: 'Draw the shop' }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'queued', id: 'm1', text: 'And the dock' }]));
  await settle(FRAME);
  return m;
}

async function answered() {
  const m = mount({ id: 'c1' });
  m.f.last().sends(...events([{ kind: 'sent', id: 'm0', text: 'Draw the shop' }, { kind: 'state', state: 'done' }]));
  await settle(FRAME);
  return m;
}

describe('the queue keys', () => {
  test('Command or Control with Shift and Enter sends the first queued message now, and never makes a new line', async () => {
    const { h } = await working();
    await typeInto('And the quay');
    expect(press('Enter', { ...mod(), shiftKey: true })).toBe(false);
    await settle();
    expect(h.calls).toEqual(['queue.now c1']);
    expect(promptValue()).toBe('And the quay');
  });

  test('Control and Enter from an empty box sends the first queued message now', async () => {
    const { h } = await working();
    expect(press('Enter', { ctrlKey: true })).toBe(false);
    await settle();
    expect(h.calls).toEqual(['queue.now c1']);
  });

  test('Alt and Arrow Up at the start of the box opens the last queued message, and not from inside the words', async () => {
    await working();
    await typeInto('mine');
    await placeCaret(2);
    expect(press('ArrowUp', { altKey: true })).toBe(true);
    await placeCaret(0);
    expect(press('ArrowUp', { altKey: true })).toBe(false);
    await settle(FRAME);
    expect(promptValue()).toBe('And the dock');
  });
});

describe('the ways of sending', () => {
  test('Command or Control with Enter sends and moves to the next conversation in the list', async () => {
    const { h, moves } = await answered();
    const off = registerAdvanceToNext((id) => () => void moves.push(`next after ${id}`));
    await typeInto('And the dock');
    press('Enter', mod());
    await settle();
    off();
    expect(h.calls).toEqual(['send c1 And the dock']);
    expect(moves).toEqual(['next after c1']);
  });

  test('Command or Control with Alt and Enter sends and starts a new chat', async () => {
    const { h, moves } = await answered();
    await typeInto('And the dock');
    press('Enter', { ...mod(), altKey: true });
    await settle();
    expect(h.calls).toEqual(['send c1 And the dock']);
    expect(moves).toEqual(['new']);
  });

  test('on the new chat, Command or Control with Enter starts the conversation in the background and stays', async () => {
    const { h, moves } = mount();
    await typeInto('Draw the shop');
    press('Enter', mod());
    await settle();
    expect(h.calls).toEqual(['start', 'send c1 Draw the shop']);
    expect(moves).toEqual([]);
    expect(promptValue()).toBe('');
  });
});

describe('the person\'s own keys', () => {
  test('a key the person binds stops the turn, and the command keeps only that key', async () => {
    saveOwnRules([{ key: 'mod+.', command: 'thread.stop' }, { key: 'mod+shift+x', command: 'thread.steerQueuedMessage' }]);
    const { h } = await working();
    fireEvent.keyDown(window, { key: '.', code: 'Period', ...mod() });
    press('Enter', { ...mod(), shiftKey: true });
    await settle();
    expect(h.calls).toEqual(['stop c1']);
    press('x', { ...mod(), shiftKey: true }, 'KeyX');
    await settle();
    expect(h.calls).toEqual(['stop c1', 'queue.now c1']);
  });

  test('Command or Control with Shift and C copies the conversation\'s link', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
    mount({ id: 'c1', addressOf: (id) => `/sprout/${id}` });
    await settle(FRAME);
    fireEvent.keyDown(window, { key: 'C', code: 'KeyC', shiftKey: true, ...mod() });
    await settle();
    expect(copied).toEqual([new URL('/sprout/c1', window.location.href).href]);
  });
});
