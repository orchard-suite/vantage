// upstream: t3code apps/web/src/components/RightPanelTabs.test.tsx@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
import { describe, expect, it } from 'bun:test';
import { surfaceShortcutActionForKey, type SurfaceShortcutEvent } from './surface-shortcut.ts';

function shortcutEvent(key: string, overrides: Partial<SurfaceShortcutEvent> = {}): SurfaceShortcutEvent {
  return { key, altKey: false, ctrlKey: false, defaultPrevented: false, isComposing: false, metaKey: false, ...overrides };
}

describe('surface shortcuts', () => {
  const actions = [
    { shortcut: 'B', available: true, label: 'Browser' },
    { shortcut: 'D', available: false, label: 'Diff' },
    { shortcut: 'T', available: true, label: 'Terminal' },
    { shortcut: 'M', available: true, label: 'Device' },
  ] as const;

  it('falls back to the physical key when the layout types a non-Latin letter or mark', () => {
    // Ukrainian layout: the B key types "и".
    expect(surfaceShortcutActionForKey(actions, shortcutEvent('и', { code: 'KeyB' }))).toBe(actions[0]);
    // Greek layout: the B key types "β".
    expect(surfaceShortcutActionForKey(actions, shortcutEvent('β', { code: 'KeyB' }))).toBe(actions[0]);
    // Thai layout: the B key types the vowel sign "ิ", a combining mark.
    expect(surfaceShortcutActionForKey(actions, shortcutEvent('ิ', { code: 'KeyB' }))).toBe(actions[0]);
    // Arabic (101) layout: the B key types lam alef "لا", two code points.
    expect(surfaceShortcutActionForKey(actions, shortcutEvent('لا', { code: 'KeyB' }))).toBe(actions[0]);
    // Ukrainian layout: the D key types "в", but the Diff surface is unavailable.
    expect(surfaceShortcutActionForKey(actions, shortcutEvent('в', { code: 'KeyD' }))).toBeNull();
  });

  it('ignores a key held with a modifier, or one already taken', () => {
    expect(surfaceShortcutActionForKey(actions, shortcutEvent('t', { metaKey: true }))).toBeNull();
    expect(surfaceShortcutActionForKey(actions, shortcutEvent('t', { defaultPrevented: true }))).toBeNull();
    expect(surfaceShortcutActionForKey(actions, shortcutEvent('t'))).toBe(actions[2]);
  });
});
