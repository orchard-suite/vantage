// upstream: t3code apps/web/src/composer-logic.test.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * T3's tests of what Enter and the send keys do in the box. Sprout has no
 * setting that makes a send need a modifier, so only T3's cases for plain
 * Enter are here.
 */
import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { DEFAULT_RESOLVED_KEYBINDINGS, mergeWithDefaultKeybindings } from './bindings.ts';
import { composerSubmissionIntentForKey } from './intent.ts';
import { compileResolvedKeybindingsConfig } from './shortcut.ts';

withDom();

describe('composerSubmissionIntentForKey', () => {
  const input = { keybindings: DEFAULT_RESOLVED_KEYBINDINGS, context: {}, platform: 'Linux', isSoftwareKeyboardOpen: false, isDraftThread: false };
  const enter = { key: 'Enter', code: 'Enter', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };

  test.each([
    [false, 'foreground'],
    [true, 'next'],
  ] as const)('Enter with Control %p is %p', (ctrlKey, expected) => {
    expect(composerSubmissionIntentForKey({ ...input, event: { ...enter, ctrlKey } })).toBe(expected);
  });

  test('starts a new thread in the background on Mod+Enter and Mod+Alt+Enter', () => {
    const draft = { ...input, isDraftThread: true };
    expect(composerSubmissionIntentForKey({ ...draft, event: { ...enter, ctrlKey: true } })).toBe('background');
    expect(composerSubmissionIntentForKey({ ...draft, event: { ...enter, ctrlKey: true, altKey: true } })).toBe('background');
    expect(composerSubmissionIntentForKey({ ...input, event: { ...enter, ctrlKey: true, altKey: true } })).toBe('background');
  });

  test('uses remapped keys and removes the old action bindings', () => {
    const keybindings = mergeWithDefaultKeybindings(
      compileResolvedKeybindingsConfig([
        { key: 'alt+q', command: 'composer.sendAlternate', when: 'composerFocus && turnRunning' },
        { key: 'alt+b', command: 'composer.sendBackground', when: 'composerFocus && draftThreadRoute' },
      ]),
    );
    const custom = { ...input, keybindings };
    expect(composerSubmissionIntentForKey({ ...custom, isRunning: true, event: { ...enter, key: 'q', altKey: true } })).toBe('alternate');
    expect(composerSubmissionIntentForKey({ ...custom, isDraftThread: true, event: { ...enter, key: 'b', altKey: true } })).toBe('background');
    expect(composerSubmissionIntentForKey({ ...custom, isRunning: true, event: { ...enter, ctrlKey: true } })).toBe('foreground');
    expect(composerSubmissionIntentForKey({ ...custom, isDraftThread: true, event: { ...enter, ctrlKey: true, shiftKey: true } })).toBeNull();
    expect(composerSubmissionIntentForKey({ ...custom, isRunning: true, event: { ...enter, ctrlKey: true, shiftKey: true } })).toBeNull();
    expect(composerSubmissionIntentForKey({ ...custom, event: { ...enter, key: 'b', altKey: true } })).toBeNull();
  });

  test.each(['MacIntel', 'Linux'])('keeps modifier submission available with the software keyboard open on %s', (platform) => {
    const modEnter = { ...enter, metaKey: platform === 'MacIntel', ctrlKey: platform !== 'MacIntel' };
    const keyboardOpen = { ...input, platform, isSoftwareKeyboardOpen: true };
    expect(composerSubmissionIntentForKey({ ...keyboardOpen, event: modEnter })).toBe('next');
    expect(composerSubmissionIntentForKey({ ...keyboardOpen, isRunning: true, event: modEnter })).toBe('alternate');
    expect(composerSubmissionIntentForKey({ ...keyboardOpen, isDraftThread: true, event: modEnter })).toBe('background');
  });

  test.each([{ isSoftwareKeyboardOpen: true }, { event: { ...enter, code: '' } }, { event: { ...enter, isComposing: true } }, { event: { ...enter, keyCode: 229 } }, { event: { ...enter, repeat: true } }])('does not submit with %j', (override) => {
    expect(composerSubmissionIntentForKey({ ...input, event: enter, ...override })).toBeNull();
  });

  test('falls through Ctrl+Enter to foreground submit when no queued message intercepted it', () => {
    const cases = [
      ['MacIntel', { composerEmpty: false }, { ctrlKey: true }, 'foreground'],
      ['MacIntel', { composerEmpty: true }, { metaKey: true, shiftKey: true }, null],
      ['Linux', { composerEmpty: true }, { ctrlKey: true, shiftKey: true }, null],
    ] as const;
    for (const [platform, context, mods, expected] of cases) {
      expect(composerSubmissionIntentForKey({ ...input, platform, context, event: { ...enter, ...mods } })).toBe(expected);
    }
  });
});
