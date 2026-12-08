// upstream: t3code apps/web/src/components/chat/composerShortcuts.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Chords that open the box's controls from anywhere on the page: Command or
 * Control with Shift and M for the model, E for its thinking level, A for
 * plan mode. A held chord does not repeat. Sprout has no hosts, workspaces,
 * or branches, so T3's chords for those are not here.
 */
import { useEffect } from 'react';
import { isMac } from './dispatch.ts';
import { markOpenToEffort } from './event-scope.ts';
import type { ComposerHandleRef } from './handle-context.ts';
import { closeOpenPopups } from '../ui/open-popups.tsx';

export type ComposerControlCommand = 'composer.effort' | 'composer.mode';
export type ComposerShortcutCommand = 'modelPicker.toggle' | ComposerControlCommand;

const CHORDS: Readonly<Record<string, ComposerShortcutCommand>> = { m: 'modelPicker.toggle', e: 'composer.effort', a: 'composer.mode' };

/** The command a key press is, with Command on a Mac and Control elsewhere, and Shift. */
export function composerShortcutCommand(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>, mac: boolean = isMac()): ComposerShortcutCommand | null {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!mod || !event.shiftKey || event.altKey) return null;
  return CHORDS[event.key.toLowerCase()] ?? null;
}

/** Presses the control that answers to this command, as a click would. */
export function openComposerControl(shell: Element | null, command: ComposerShortcutCommand): boolean {
  const trigger = Array.from(shell?.querySelectorAll<HTMLButtonElement>(`button[data-composer-shortcut~="${command}"]:not(:disabled)`) ?? []).find((element) => !element.closest('[inert]'));
  if (!trigger) return false;
  if (trigger.getAttribute('aria-expanded') !== 'true') closeOpenPopups();
  trigger.focus({ preventScroll: true });
  if (command === 'composer.effort') markOpenToEffort(trigger);
  trigger.click();
  return true;
}

export function useComposerShortcuts(composerRef: ComposerHandleRef, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = composerShortcutCommand(event);
      if (!command || event.defaultPrevented) return;
      event.preventDefault();
      if (event.repeat) return;
      composerRef.current?.openControl(command);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [composerRef, enabled]);
}
