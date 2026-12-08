// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * What Enter, and the keys bound to the ways of sending, do in the message
 * box: send here (foreground), send the other way while a turn runs
 * (alternate), start the conversation and stay on a new one (background),
 * or send and move to the next conversation (next). From T3's composer
 * logic. Sprout has no setting that makes a send need a modifier, so plain
 * Enter always sends.
 */
import type { KeyCommand } from './bindings.ts';
import { keyCommandOf, type Bindings } from './keys.ts';
import type { ShortcutEventLike } from './matching.ts';
import type { ShortcutContext } from './shortcut.ts';

export type ComposerSubmissionIntent = 'foreground' | 'background' | 'next' | 'alternate';

const SEND_COMMANDS: ReadonlySet<KeyCommand> = new Set(['composer.sendAlternate', 'composer.sendBackground', 'composer.sendAndNewThread', 'composer.sendAndNextThread']);

export function composerSubmissionIntentForKey(input: {
  readonly event: ShortcutEventLike & { readonly isComposing?: boolean; readonly keyCode?: number; readonly repeat?: boolean; readonly target?: EventTarget | null };
  /** The state the chat's own key listener sees, so both read Enter alike. */
  readonly context?: ShortcutContext | (() => ShortcutContext);
  readonly platform?: string;
  readonly keybindings?: Bindings;
  readonly isSoftwareKeyboardOpen: boolean;
  readonly isDraftThread: boolean;
  readonly isRunning?: boolean;
}): ComposerSubmissionIntent | null {
  const { event } = input;
  if (event.isComposing || event.keyCode === 229 || event.repeat) return null;
  // A software keyboard's Enter has no physical key behind it, so its `code` is empty.
  const isSoftwareKeyboardEnter = input.isSoftwareKeyboardOpen || event.code === '';
  if (isSoftwareKeyboardEnter && event.key === 'Enter' && !event.metaKey && !event.ctrlKey) return null;
  const command = keyCommandOf(event, {
    ...(input.platform === undefined ? {} : { platform: input.platform }),
    ...(input.keybindings === undefined ? {} : { keybindings: input.keybindings }),
    ...(event.key === 'Enter' ? {} : { matchCommand: (candidate: KeyCommand) => SEND_COMMANDS.has(candidate) }),
    context: () => ({
      ...(typeof input.context === 'function' ? input.context() : input.context),
      composerFocus: true,
      editableFocus: true,
      draftThreadRoute: input.isDraftThread,
      turnRunning: input.isRunning === true,
    }),
  });
  if (command === 'composer.sendAlternate' && input.isRunning) return 'alternate';
  if (command === 'composer.sendBackground' && input.isDraftThread) return 'background';
  if (command === 'composer.sendAndNewThread' && !input.isDraftThread) return 'background';
  if (command === 'composer.sendAndNextThread' && !input.isDraftThread) return 'next';
  // The chat's key listener takes the steer key whenever a message is queued, so reaching here means none is.
  if ((command !== null && command !== 'thread.steerQueuedMessage') || event.key !== 'Enter' || event.shiftKey || event.altKey) return null;
  return 'foreground';
}
