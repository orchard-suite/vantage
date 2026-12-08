// upstream: t3code apps/web/src/keybindings.test.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * T3's tests of reading a key press against the bindings, for the commands
 * this chat has. The terminal, script, and environment cases are not here:
 * Sprout has none of them.
 */
import { describe, expect, test } from 'bun:test';
import { DEFAULT_RESOLVED_KEYBINDINGS, mergeWithDefaultKeybindings } from './bindings.ts';
import type { ShortcutEventLike } from './matching.ts';
import { compileResolvedKeybindingsConfig, resolveShortcutCommand, type KeybindingShortcut, type KeybindingWhenNode, type ResolvedKeybindingRule, type ShortcutContext } from './shortcut.ts';

function event(overrides: Partial<ShortcutEventLike> = {}): ShortcutEventLike {
  return { key: 'j', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...overrides };
}

function modShortcut(key: string, overrides: Partial<Omit<KeybindingShortcut, 'key'>> = {}): KeybindingShortcut {
  return { key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, modKey: true, ...overrides };
}

const whenIdentifier = (name: string): KeybindingWhenNode => ({ type: 'identifier', name });

interface TestBinding {
  readonly shortcut: KeybindingShortcut;
  readonly command: string;
  readonly whenAst?: KeybindingWhenNode;
}

const compile = (bindings: readonly TestBinding[]): ReadonlyArray<ResolvedKeybindingRule> => bindings.map((b) => ({ command: b.command, shortcut: b.shortcut, ...(b.whenAst ? { whenAst: b.whenAst } : {}) }));

const resolve = <C extends string>(input: ShortcutEventLike, keybindings: ReadonlyArray<ResolvedKeybindingRule<C>>, platform: string, context: ShortcutContext = {}): C | null => resolveShortcutCommand(input, keybindings, { platform, readContext: () => context });

const DEFAULT_BINDINGS = compile([
  { shortcut: modShortcut('b'), command: 'sidebar.toggle' },
  { shortcut: modShortcut('b', { altKey: true }), command: 'rightPanel.toggle' },
]);

describe('thread undo shortcut', () => {
  test('leaves native undo alone inside text fields', () => {
    expect(resolve(event({ key: 'z', ctrlKey: true }), DEFAULT_RESOLVED_KEYBINDINGS, 'Win32', { editableFocus: true })).toBeNull();
    expect(resolve(event({ key: 'z', ctrlKey: true }), DEFAULT_RESOLVED_KEYBINDINGS, 'Win32', { editableFocus: false })).toBe('thread.undo');
  });
});

describe('chat/editor shortcuts', () => {
  test('preserves a user-configured thread panel shortcut instead of its default', () => {
    const bindings = mergeWithDefaultKeybindings(compileResolvedKeybindingsConfig([{ key: 'mod+alt+shift+b', command: 'threadPanel.toggle' }]));
    expect(resolve(event({ key: 'b', metaKey: true, altKey: true, shiftKey: true }), bindings, 'MacIntel')).toBe('threadPanel.toggle');
    expect(resolve(event({ key: 'b', metaKey: true, shiftKey: true }), bindings, 'MacIntel')).toBeNull();
  });
});

describe('cross-command precedence', () => {
  test('uses when + order so a later focused rule overrides a global rule', () => {
    const keybindings = compile([
      { shortcut: modShortcut('n'), command: 'chat.new' },
      { shortcut: modShortcut('n'), command: 'chat.find', whenAst: whenIdentifier('composerFocus') },
    ]);
    expect(resolve(event({ key: 'n', metaKey: true }), keybindings, 'MacIntel', { composerFocus: true })).toBe('chat.find');
    expect(resolve(event({ key: 'n', metaKey: true }), keybindings, 'MacIntel', { composerFocus: false })).toBe('chat.new');
  });
});

describe('resolveShortcutCommand', () => {
  test('matches punctuation shortcuts by physical key across keyboard layouts', () => {
    const keybindings = compile([{ shortcut: modShortcut("'", { shiftKey: true }), command: 'diff.toggle' }]);
    expect(resolve(event({ key: '@', code: 'Quote', metaKey: true, shiftKey: true }), keybindings, 'MacIntel')).toBe('diff.toggle');
    expect(resolve(event({ key: '"', code: 'Digit2', metaKey: true, shiftKey: true }), keybindings, 'MacIntel')).toBeNull();
  });

  test('matches Option-modified letters using the physical key code on macOS', () => {
    expect(resolve(event({ key: '∫', code: 'KeyB', metaKey: true, altKey: true }), DEFAULT_BINDINGS, 'MacIntel')).toBe('rightPanel.toggle');
  });

  test('matches non-Latin layout letters using the physical key code', () => {
    const keybindings = compile([{ shortcut: modShortcut('d'), command: 'diff.toggle' }]);
    expect(resolve(event({ key: 'в', code: 'KeyD', metaKey: true }), keybindings, 'MacIntel')).toBe('diff.toggle');
  });

  test('ignores the physical key code when the layout types a different Latin letter', () => {
    const keybindings = compile([{ shortcut: modShortcut('d'), command: 'diff.toggle' }]);
    expect(resolve(event({ key: 'a', code: 'KeyD', metaKey: true }), keybindings, 'MacIntel')).toBeNull();
    expect(resolve(event({ key: 'd', code: 'KeyL', metaKey: true }), keybindings, 'MacIntel')).toBe('diff.toggle');
  });
});

describe('composer shortcuts', () => {
  test('reserves the alternate send chord for the focused composer while a turn runs', () => {
    const shiftedEnter = event({ key: 'Enter', shiftKey: true, metaKey: true });
    const context = { composerFocus: true, turnRunning: true };
    expect(resolve(shiftedEnter, DEFAULT_RESOLVED_KEYBINDINGS, 'MacIntel', context)).toBe('thread.steerQueuedMessage');
    expect(resolve(shiftedEnter, DEFAULT_RESOLVED_KEYBINDINGS, 'MacIntel', { ...context, composerFocus: false })).toBe('thread.steerQueuedMessage');
    expect(resolve(event({ key: 'Enter', metaKey: true }), DEFAULT_RESOLVED_KEYBINDINGS, 'MacIntel', context)).toBe('composer.sendAlternate');
  });

  test('binds Ctrl+Enter to send the first queued message without hijacking other inputs', () => {
    const ctrlEnter = event({ key: 'Enter', ctrlKey: true });
    const at = (platform: string, context: ShortcutContext) => resolve(ctrlEnter, DEFAULT_RESOLVED_KEYBINDINGS, platform, context);
    expect(at('MacIntel', { composerFocus: true, editableFocus: true, composerEmpty: false })).toBe('thread.steerQueuedMessage');
    for (const platform of ['MacIntel', 'Win32', 'Linux']) expect(at(platform, { editableFocus: true, composerFocus: false })).toBeNull();
    for (const platform of ['Win32', 'Linux']) {
      expect(at(platform, { turnRunning: true })).toBe('thread.steerQueuedMessage');
      expect(at(platform, { composerFocus: true, editableFocus: true, composerEmpty: true, turnRunning: true })).toBe('thread.steerQueuedMessage');
      expect(at(platform, { composerFocus: true, editableFocus: true, composerEmpty: false, turnRunning: true })).toBe('composer.sendAlternate');
      expect(at(platform, { composerFocus: true, editableFocus: true, composerEmpty: true, turnRunning: false })).toBe('thread.steerQueuedMessage');
      expect(at(platform, { composerFocus: true, editableFocus: true, composerEmpty: false, turnRunning: false })).toBe('composer.sendAndNextThread');
    }
  });

  test('leaves AltGr text entry alone with a custom Alt binding', () => {
    const altEffortBindings = compileResolvedKeybindingsConfig([{ key: 'mod+alt+e', command: 'composer.effort' }]);
    for (const platform of ['Win32', 'Linux']) {
      const input = event({ key: '€', code: 'KeyE', ctrlKey: true, altKey: true, getModifierState: (key) => key === 'AltGraph' });
      expect(resolve(input, altEffortBindings, platform)).toBeNull();
      expect(resolve({ ...input, getModifierState: () => false }, altEffortBindings, platform)).toBe('composer.effort');
    }
  });

  test('reads context only once a binding the caller handles matches the key', () => {
    let reads = 0;
    const readContext = (): ShortcutContext => {
      reads += 1;
      return { composerFocus: true, editableFocus: true };
    };
    const options = { platform: 'MacIntel', readContext };
    expect(resolveShortcutCommand(event({ key: 'a' }), DEFAULT_RESOLVED_KEYBINDINGS, options)).toBeNull();
    expect(resolveShortcutCommand(event({ key: 'k', metaKey: true }), DEFAULT_RESOLVED_KEYBINDINGS, { ...options, matchCommand: (c) => c === 'sidebar.toggle' })).toBeNull();
    expect(reads).toBe(0);
    expect(resolveShortcutCommand(event({ key: 'Enter', metaKey: true }), DEFAULT_RESOLVED_KEYBINDINGS, options)).toBe('composer.sendAndNextThread');
    expect(reads).toBeGreaterThan(0);
  });
});
