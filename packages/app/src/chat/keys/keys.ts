// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The tab's key bindings: the defaults and the person's own rules, read again
 * when another tab changes them. Every keyboard command in the chat asks
 * here which command a press is, so a rule the person writes moves the key
 * everywhere at once, and every hint names the key it is bound to.
 */
import { useSyncExternalStore } from 'react';
import { KEYBINDINGS_STORAGE_KEY, readOwnRules, resolveKeybindings, type KeyCommand } from './bindings.ts';
import { isEditableFocused } from './editable.ts';
import { getKeyboardLayoutMap } from './layout.ts';
import { isMacPlatform, resolveEventKeys, type ShortcutEventLike } from './matching.ts';
import { resolveShortcutCommand, shortcutLabelForCommand, type KeybindingRule, type ResolvedKeybindingRule, type ShortcutContext } from './shortcut.ts';

export type Bindings = ReadonlyArray<ResolvedKeybindingRule<KeyCommand>>;

const platform = (): string => (typeof navigator === 'undefined' ? '' : navigator.platform);

function readStored(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEYBINDINGS_STORAGE_KEY);
  } catch {
    return null;
  }
}

let raw: string | null | undefined;
let bindings: Bindings = resolveKeybindings();
const listeners = new Set<() => void>();

function current(): Bindings {
  const stored = readStored();
  if (stored !== raw) {
    raw = stored;
    bindings = resolveKeybindings(readOwnRules(stored));
  }
  return bindings;
}

const onStorage = (event: StorageEvent): void => {
  if (event.key === KEYBINDINGS_STORAGE_KEY) for (const l of listeners) l();
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** Saves a person's own rules and tells every reader in the tab. */
export function saveOwnRules(rules: ReadonlyArray<KeybindingRule<KeyCommand>>): void {
  localStorage.setItem(KEYBINDINGS_STORAGE_KEY, JSON.stringify(rules));
  for (const l of listeners) l();
}

/** The bindings, drawn again when the person changes them. */
export function useKeybindings(): Bindings {
  return useSyncExternalStore(subscribe, current, current);
}

export interface KeyReadOptions {
  /** The chat's state, read only when a binding's key matches. */
  readonly context?: () => ShortcutContext;
  /** The commands the caller handles: a press no handled binding matches reads no state. */
  readonly matchCommand?: (command: KeyCommand) => boolean;
  readonly platform?: string;
  readonly keybindings?: Bindings;
}

/** The page state every condition can read without asking the chat. */
function baseContext(on: string, target: EventTarget | null | undefined): Record<string, boolean> {
  return { isMac: isMacPlatform(on), isWeb: true, isDesktop: false, editableFocus: isEditableFocused(target ?? (typeof document === 'undefined' ? null : document.activeElement)) };
}

/** The command a key press is. */
export function keyCommandOf(event: ShortcutEventLike & { readonly target?: EventTarget | null }, options: KeyReadOptions = {}): KeyCommand | null {
  const on = options.platform ?? platform();
  return resolveShortcutCommand(event, options.keybindings ?? current(), {
    platform: on,
    keyboardLayoutMap: getKeyboardLayoutMap(),
    readContext: () => ({ ...baseContext(on, event.target), ...options.context?.() }),
    matchCommand: options.matchCommand,
  });
}

/** Whether a key press is this command. */
export const isKeyCommand = (event: ShortcutEventLike & { readonly target?: EventTarget | null }, command: KeyCommand, options: Omit<KeyReadOptions, 'matchCommand'> = {}): boolean => keyCommandOf(event, { ...options, matchCommand: (c) => c === command }) === command;

/** The key a command runs on in this state, as a hint shows it; none when it has no key. */
export function shortcutLabelFor(command: KeyCommand, context: ShortcutContext = {}, on: string = platform(), list: Bindings = current()): string | null {
  return shortcutLabelForCommand(list, command, on, { isMac: isMacPlatform(on), isWeb: true, isDesktop: false, editableFocus: false, ...context });
}

/** Command or Control with B over selected text: the box's bold, never the list's toggle. From T3's keybindings. */
export function isRichTextBoldShortcut(event: ShortcutEventLike & { readonly type?: string }, selection: Pick<Selection, 'isCollapsed'> | null): boolean {
  if (event.type !== undefined && event.type !== 'keydown') return false;
  return selection !== null && !selection.isCollapsed && resolveEventKeys(event).has('b') && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
}
