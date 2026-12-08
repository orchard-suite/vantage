// upstream: t3code apps/web/src/lib/selectionActions.browser.test.ts@81067ae2c3be73c6986eb40c315527df1d700d67
import { describe, expect, it, mock } from 'bun:test';
import { withDom } from '../../testing/dom.ts';
import { observeSelectionActions, resolveSelectionToolbarPosition } from './selection-actions.ts';

withDom();

describe('observeSelectionActions', () => {
  it('consumes Escape only while an action element is shown', () => {
    // A side chat pane listens around the viewport; the main chat listens on the window.
    const pane = document.body.appendChild(document.createElement('div'));
    const element = pane.appendChild(document.createElement('div'));
    let actionElement: HTMLElement | null = document.createElement('button');
    const onDismiss = mock(() => {
      actionElement = null;
    });
    const actions = observeSelectionActions({ element, getActionElement: () => actionElement, onSelection: () => {}, onDismiss });
    const reached: string[] = [];
    const onPane = () => reached.push('pane');
    const onWindow = () => reached.push('window');
    pane.addEventListener('keydown', onPane);
    window.addEventListener('keydown', onWindow);
    const escape = (target: EventTarget) => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    try {
      expect(escape(element)).toBe(true);
      expect(reached).toEqual([]);
      expect(escape(element)).toBe(false);
      expect(reached).toEqual(['pane', 'window']);

      reached.length = 0;
      actionElement = document.createElement('button');
      expect(escape(document.body)).toBe(true);
      expect(reached).toEqual([]);
      expect(onDismiss).toHaveBeenCalledTimes(3);
    } finally {
      actions.dispose();
      pane.removeEventListener('keydown', onPane);
      window.removeEventListener('keydown', onWindow);
      pane.remove();
    }
  });
});

describe('resolveSelectionToolbarPosition', () => {
  const bounds = { left: 0, top: 100, right: 800, bottom: 700 };
  const viewport = { width: 1000, height: 800 };
  const size = { width: 120, height: 30 };

  it('sits above the selection at the anchor edge', () => {
    expect(resolveSelectionToolbarPosition({ bounds, viewport, size, anchorLeft: 40, selection: { top: 300, bottom: 320 } })).toEqual({ x: 40, y: 264 });
  });

  it('goes below when there is no room above, and pins to the top when neither side has room', () => {
    expect(resolveSelectionToolbarPosition({ bounds, viewport, size, anchorLeft: 40, selection: { top: 110, bottom: 130 } })).toEqual({ x: 40, y: 136 });
    expect(resolveSelectionToolbarPosition({ bounds, viewport, size, anchorLeft: 40, selection: { top: 100, bottom: 700 } })).toEqual({ x: 40, y: 108 });
  });

  it('stays inside the bounds on the right', () => {
    expect(resolveSelectionToolbarPosition({ bounds, viewport, size, anchorLeft: 760, selection: { top: 300, bottom: 320 } }).x).toBe(672);
  });
});
