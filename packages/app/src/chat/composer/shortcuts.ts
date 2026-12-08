// upstream: t3code apps/web/src/components/chat/composerShortcuts.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Chords that open or step the box's controls from anywhere on the page:
 * the model picker, its thinking level, and plan mode. A held chord does not
 * repeat. Sprout has no hosts, workspaces, or branches, so T3's chords for
 * those are not here.
 */
import type { KeyCommand } from '../keys/bindings.ts';
import type { ChatShortcutCommands, ChatShortcutHandler } from '../keys/use-chat-shortcuts.ts';
import { closeOpenPopups } from '../ui/open-popups.tsx';
import { markOpenToEffort } from './event-scope.ts';

/** The controls a chord presses, as a click would. */
export type ComposerControlCommand = 'modelPicker.toggle' | 'composer.effort' | 'composer.mode';

/** What the chords need of the box. */
export interface ComposerChordTarget {
  openControl(command: ComposerControlCommand): void;
  stepEffort(direction: 1 | -1): void;
}

const COMPOSER_SHORTCUT_KEYS = ['modelPicker.toggle', 'composer.increaseEffort', 'composer.decreaseEffort', 'composer.effort', 'composer.mode'] as const satisfies readonly KeyCommand[];

export const COMPOSER_SHORTCUT_COMMANDS: ReadonlySet<KeyCommand> = new Set(COMPOSER_SHORTCUT_KEYS);

const openControl =
  (composerRef: { readonly current: ComposerChordTarget | null }, control: ComposerControlCommand): ChatShortcutHandler =>
  ({ event }) => {
    if (!event.repeat) composerRef.current?.openControl(control);
  };

/** Chords that open or step the box's controls. Held keys do not repeat them. */
export function composerShortcutCommands(composerRef: { readonly current: ComposerChordTarget | null }): ChatShortcutCommands {
  return {
    'modelPicker.toggle': openControl(composerRef, 'modelPicker.toggle'),
    'composer.increaseEffort': ({ event }) => {
      if (!event.repeat) composerRef.current?.stepEffort(1);
    },
    'composer.decreaseEffort': ({ event }) => {
      if (!event.repeat) composerRef.current?.stepEffort(-1);
    },
    'composer.effort': openControl(composerRef, 'composer.effort'),
    'composer.mode': openControl(composerRef, 'composer.mode'),
  } satisfies Record<(typeof COMPOSER_SHORTCUT_KEYS)[number], ChatShortcutHandler>;
}

/** Presses the control that answers to this command, as a click would. */
export function openComposerControl(shell: Element | null, command: ComposerControlCommand): boolean {
  const trigger = Array.from(shell?.querySelectorAll<HTMLButtonElement>(`button[data-composer-shortcut~="${command}"]:not(:disabled)`) ?? []).find((element) => !element.closest('[inert]'));
  if (!trigger) return false;
  if (trigger.getAttribute('aria-expanded') !== 'true') closeOpenPopups();
  trigger.focus({ preventScroll: true });
  if (command === 'composer.effort') markOpenToEffort(trigger);
  trigger.click();
  return true;
}
