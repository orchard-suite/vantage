import { describe, expect, test } from 'bun:test';
import { alternateComposerDispatchAction, alternateModifierHeld, resolveComposerDispatchMode } from './dispatch.ts';

describe('resolveComposerDispatchMode', () => {
  test('a send with no answer under way simply sends', () => {
    expect(resolveComposerDispatchMode({ running: false, alternateModifier: true })).toBe('auto');
  });

  test('while Sprout answers, a send queues, and the other way sends now', () => {
    expect(resolveComposerDispatchMode({ running: true, alternateModifier: false })).toBe('queue');
    expect(resolveComposerDispatchMode({ running: true, alternateModifier: true })).toBe('now');
    expect(resolveComposerDispatchMode({ running: true, alternateModifier: false, activeTurnDefault: 'now' })).toBe('now');
    expect(resolveComposerDispatchMode({ running: true, alternateModifier: true, activeTurnDefault: 'now' })).toBe('queue');
  });

  test('the other way is the opposite of the default', () => {
    expect(alternateComposerDispatchAction()).toBe('now');
    expect(alternateComposerDispatchAction('now')).toBe('queue');
  });

  test('the key for the other way is Command on a Mac and Control elsewhere', () => {
    expect(alternateModifierHeld({ metaKey: true, ctrlKey: false }, true)).toBe(true);
    expect(alternateModifierHeld({ metaKey: false, ctrlKey: true }, true)).toBe(false);
    expect(alternateModifierHeld({ metaKey: false, ctrlKey: true }, false)).toBe(true);
    expect(alternateModifierHeld({ metaKey: true, ctrlKey: false }, false)).toBe(false);
  });
});
