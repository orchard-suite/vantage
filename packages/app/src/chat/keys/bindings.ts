// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Sprout's keyboard commands and the keys they start on, T3's defaults for
 * the commands this chat has. A command a person binds keeps only their
 * keys; a later rule for the same key wins. T3's commands for terminals, previews,
 * diffs, files, hosts, and its usage page are not here: Sprout has none of
 * them, and the feature list says why for each.
 */
import { compileResolvedKeybindingsConfig, MAX_KEYBINDINGS_COUNT, type KeybindingRule, type ResolvedKeybindingRule } from './shortcut.ts';

export const COMMANDS = [
  'commandPalette.toggle',
  'sidebar.toggle',
  'workspace.focusNext',
  'workspace.focusPrevious',
  'rightPanel.toggle',
  'rightPanel.toggleMaximized',
  'threadPanel.toggle',
  'chat.new',
  'chat.newWithoutSpace',
  'chat.find',
  'composer.stash',
  'composer.sendAlternate',
  'composer.sendBackground',
  'composer.sendAndNewThread',
  'composer.sendAndNextThread',
  'composer.effort',
  'composer.increaseEffort',
  'composer.decreaseEffort',
  'modelPicker.toggle',
  'thread.stop',
  'thread.steerQueuedMessage',
  'thread.editQueuedMessage',
  'thread.previous',
  'thread.next',
  'thread.copyReference',
  'thread.settle',
  'thread.pin',
  'thread.undo',
] as const;

export type KeyCommand = (typeof COMMANDS)[number];

const isCommand = (value: string): value is KeyCommand => (COMMANDS as readonly string[]).includes(value);

/** The keys each command starts on. A command with none runs only once a person binds it. */
export const DEFAULT_KEYBINDINGS: ReadonlyArray<KeybindingRule<KeyCommand>> = [
  { key: 'mod+k', command: 'commandPalette.toggle' },
  { key: 'mod+b', command: 'sidebar.toggle' },
  { key: 'f6', command: 'workspace.focusNext' },
  { key: 'shift+f6', command: 'workspace.focusPrevious' },
  { key: 'mod+f6', command: 'workspace.focusNext' },
  { key: 'mod+shift+f6', command: 'workspace.focusPrevious' },
  { key: 'mod+alt+b', command: 'rightPanel.toggle' },
  { key: 'mod+alt+e', command: 'rightPanel.toggleMaximized' },
  { key: 'mod+shift+b', command: 'threadPanel.toggle' },
  { key: 'mod+s', command: 'composer.stash' },
  { key: 'mod+shift+enter', command: 'thread.steerQueuedMessage' },
  { key: 'alt+arrowup', command: 'thread.editQueuedMessage', when: 'composerFocus' },
  { key: 'mod+enter', command: 'composer.sendAlternate', when: 'composerFocus && turnRunning' },
  { key: 'mod+enter', command: 'composer.sendBackground', when: 'composerFocus && draftThreadRoute' },
  { key: 'mod+alt+enter', command: 'composer.sendBackground', when: 'composerFocus && draftThreadRoute' },
  { key: 'mod+alt+enter', command: 'composer.sendAndNewThread', when: 'composerFocus && !draftThreadRoute' },
  { key: 'mod+enter', command: 'composer.sendAndNextThread', when: 'composerFocus && !draftThreadRoute && !turnRunning' },
  { key: 'ctrl+enter', command: 'thread.steerQueuedMessage', when: '(!editableFocus || composerFocus) && (isMac || !composerFocus || composerEmpty)' },
  { key: 'mod+n', command: 'chat.new' },
  { key: 'mod+shift+o', command: 'chat.new' },
  { key: 'mod+alt+n', command: 'chat.newWithoutSpace' },
  { key: 'mod+f', command: 'chat.find' },
  { key: 'mod+shift+m', command: 'modelPicker.toggle' },
  { key: 'mod+shift+e', command: 'composer.effort' },
  { key: 'mod+shift+[', command: 'thread.previous' },
  { key: 'mod+shift+]', command: 'thread.next' },
  { key: 'mod+shift+c', command: 'thread.copyReference' },
  { key: 'mod+shift+s', command: 'thread.settle' },
  { key: 'mod+shift+p', command: 'thread.pin' },
  { key: 'mod+z', command: 'thread.undo', when: '!editableFocus' },
];

/** Where a person's own rules are kept in this browser: a JSON list of `{ key, command, when? }`. */
export const KEYBINDINGS_STORAGE_KEY = 'sprout.keybindings';

/** A person's own rules as stored, keeping only those that name a command this chat has. */
export function readOwnRules(raw: string | null): KeybindingRule<KeyCommand>[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((rule: unknown) => {
    if (typeof rule !== 'object' || rule === null) return [];
    const { key, command, when } = rule as Record<string, unknown>;
    if (typeof key !== 'string' || typeof command !== 'string' || !isCommand(command)) return [];
    return [{ key, command, ...(typeof when === 'string' ? { when } : {}) }];
  });
}

export const DEFAULT_RESOLVED_KEYBINDINGS = compileResolvedKeybindingsConfig(DEFAULT_KEYBINDINGS);

/** A person's own rules over the defaults: a command they bind keeps only their keys, and the rest keep the defaults. */
export function mergeWithDefaultKeybindings(custom: ReadonlyArray<ResolvedKeybindingRule<KeyCommand>>): ReadonlyArray<ResolvedKeybindingRule<KeyCommand>> {
  if (custom.length === 0) return [...DEFAULT_RESOLVED_KEYBINDINGS];
  const overridden = new Set(custom.map((binding) => binding.command));
  const merged = [...DEFAULT_RESOLVED_KEYBINDINGS.filter((binding) => !overridden.has(binding.command)), ...custom];
  return merged.length <= MAX_KEYBINDINGS_COUNT ? merged : merged.slice(-MAX_KEYBINDINGS_COUNT);
}

/** The defaults with a person's own rules, compiled for matching. */
export const resolveKeybindings = (own: ReadonlyArray<KeybindingRule<KeyCommand>> = []) => mergeWithDefaultKeybindings(compileResolvedKeybindingsConfig(own));
