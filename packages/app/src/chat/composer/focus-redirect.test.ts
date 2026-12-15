import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup } from '@testing-library/react';
import { pasteTextToFocusComposer, shouldTypeToFocusComposer } from './focus-redirect.ts';

withDom();

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function keyOn(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  let seen: KeyboardEvent | undefined;
  const listen = (event: Event) => void (seen = event as KeyboardEvent);
  window.addEventListener('keydown', listen, true);
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, ...init }));
  window.removeEventListener('keydown', listen, true);
  if (!seen) throw new Error('no key event');
  return seen;
}

describe('type to focus', () => {
  test('a letter typed on the page goes to the box', () => {
    document.body.innerHTML = '<main><p>An answer</p></main>';
    expect(shouldTypeToFocusComposer(keyOn(document.querySelector('p')!, 'h'))).toBe(true);
  });

  test('a field, a control, a chord, or a named key keeps its own key', () => {
    document.body.innerHTML = '<input /><button>Go</button><p>An answer</p>';
    expect(shouldTypeToFocusComposer(keyOn(document.querySelector('input')!, 'h'))).toBe(false);
    expect(shouldTypeToFocusComposer(keyOn(document.querySelector('button')!, 'h'))).toBe(false);
    expect(shouldTypeToFocusComposer(keyOn(document.querySelector('p')!, 'h', { metaKey: true }))).toBe(false);
    expect(shouldTypeToFocusComposer(keyOn(document.querySelector('p')!, 'Enter'))).toBe(false);
  });

  test('an open dialog or menu keeps every key', () => {
    document.body.innerHTML = '<p>An answer</p><div data-slot="menu-popup" data-open></div>';
    expect(shouldTypeToFocusComposer(keyOn(document.querySelector('p')!, 'h'))).toBe(false);
  });
});

describe('paste to focus', () => {
  test('text pasted on the page goes to the box, and a paste into a field stays there', () => {
    document.body.innerHTML = '<p>An answer</p><textarea></textarea>';
    const paste = (target: Element): string | null => {
      const data = new DataTransfer();
      data.setData('text/plain', 'Draw the shop');
      const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, composed: true });
      let result: string | null = null;
      const listen = (e: Event) => void (result = pasteTextToFocusComposer(e as ClipboardEvent));
      window.addEventListener('paste', listen, true);
      target.dispatchEvent(event);
      window.removeEventListener('paste', listen, true);
      return result;
    };
    expect(paste(document.querySelector('p')!)).toBe('Draw the shop');
    expect(paste(document.querySelector('textarea')!)).toBeNull();
  });
});
