// upstream: t3code apps/web/src/components/chat/useChatShortcuts.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The chat's keyboard commands on the window, and Escape closing find. A
 * press is read once against the bindings; the chat's state is read only
 * when a binding the chat handles matches. A handler that answers false lets
 * the key through, so a command with nothing to act on leaves the browser
 * its key. A side chat's pane keeps its own find, queue, and box chords; the
 * panel's keys still reach the main chat from inside it. Sprout has no
 * terminal, project scripts, or branch toolbar, so T3's guards for those are
 * not here.
 */
import { useEffect } from 'react';
import { isInsideComposerFloatingLayer } from '../composer/event-scope.ts';
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from '../composer/focus-redirect.ts';
import { COMPOSER_SHORTCUT_COMMANDS, composerShortcutCommands, type ComposerChordTarget } from '../composer/shortcuts.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import type { KeyCommand } from './bindings.ts';
import { keyCommandOf } from './keys.ts';
import type { ShortcutContext } from './shortcut.ts';

/** Returning false lets the key through. */
export type ChatShortcutHandler = (context: { readonly event: KeyboardEvent }) => boolean | void;

export type ChatShortcutCommands = Partial<Record<KeyCommand, ChatShortcutHandler>>;

/** Window-level commands the main chat still runs while focus is in its side chat pane. */
const SIDE_CHAT_PANE_COMMANDS: ReadonlySet<KeyCommand> = new Set(['rightPanel.toggle', 'rightPanel.toggleMaximized']);
/** A side chat's own commands, run from anywhere in its pane: its find and its queue. */
const SIDE_CHAT_OWN_COMMANDS: ReadonlySet<KeyCommand> = new Set(['chat.find', 'thread.steerQueuedMessage', 'thread.editQueuedMessage']);
const OPEN_LAYER = `:is(${TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR}):not([data-slot="sheet-popup"])`;
const PORTALLED_POPUP = OPEN_LAYER;
/** The hub's command palette, or the space picker in its look, open over the page. */
const PALETTE_OPEN = 'dialog.pal[open]';

let popupOwner: Element | null = null;
const embeddedPanes = new Set<Element>();

const isPaletteOpen = (): boolean => document.querySelector(PALETTE_OPEN) !== null;

function isInsidePortalledPopup(target: Element): boolean {
  return isInsideComposerFloatingLayer(target) || target.closest(PORTALLED_POPUP) !== null;
}

function trackPopupOwner(target: EventTarget | null): void {
  if (!(target instanceof Element) || target.hasAttribute('data-base-ui-focus-guard')) return;
  const pane = target.closest('[data-side-chat-pane]');
  if (pane === null && isInsidePortalledPopup(target)) return;
  popupOwner = pane && embeddedPanes.has(pane) ? pane : null;
}

const onPopupOwnerEvent = (event: Event): void => trackPopupOwner(event.target);

function sideChatOwnerFor(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  const pane = target.closest('[data-side-chat-pane]');
  if (pane) return pane;
  return popupOwner?.isConnected && isInsidePortalledPopup(target) && popupOwner.closest('[inert]') === null ? popupOwner : null;
}

/** Whether a key event belongs to a side chat: pressed in its pane or in a popup it opened. */
export function isSideChatShortcutTarget(target: EventTarget | null): boolean {
  return sideChatOwnerFor(target) !== null;
}

/** Whether a side chat's key was pressed in its pane or a box popup. Its other popups keep their keys. */
export function isSideChatCommandTarget(target: EventTarget | null): boolean {
  return target instanceof Element && (target.closest('[data-side-chat-pane]') !== null || isInsideComposerFloatingLayer(target));
}

export interface ChatShortcutsInput {
  readonly enabled: boolean;
  /** A side chat inside the page: it handles its pane's find, queue, and box chords. */
  readonly embedded?: boolean;
  /** The box's element, whose pane an embedded chat answers in. */
  readonly composerElement?: HTMLElement | null;
  readonly getContext: (target: EventTarget | null) => ShortcutContext;
  readonly findActive: boolean;
  readonly closeFind: () => void;
  /** Takes the box's chords. */
  readonly composerRef: { readonly current: ComposerChordTarget | null };
  readonly commands: ChatShortcutCommands;
}

export function useChatShortcuts(input: ChatShortcutsInput): void {
  const embedded = input.embedded === true;
  const composerElement = embedded ? (input.composerElement ?? null) : null;
  const handleShortcut = useStableCallback((event: KeyboardEvent) => {
    if (event.target instanceof Element && event.target.closest('[data-keybinding-capture]')) return;
    if (input.findActive && event.key === 'Escape') return;
    if (!input.enabled || isPaletteOpen() || event.defaultPrevented) return;
    const inSideChatPane = sideChatOwnerFor(event.target) !== null;
    const command = keyCommandOf(event, {
      matchCommand: (candidate) => (inSideChatPane ? SIDE_CHAT_PANE_COMMANDS.has(candidate) : input.commands[candidate] !== undefined || COMPOSER_SHORTCUT_COMMANDS.has(candidate)),
      context: () => input.getContext(event.target),
    });
    if (!command || (inSideChatPane && !SIDE_CHAT_PANE_COMMANDS.has(command))) return;
    const blockedByOpenLayer = command === 'rightPanel.toggle' || command === 'rightPanel.toggleMaximized';
    if (blockedByOpenLayer && document.querySelector(OPEN_LAYER) !== null) return;
    // Escape dismisses any open layer before it stops a turn.
    if (command === 'thread.stop' && event.key === 'Escape' && document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null) return;
    const run = input.commands[command] ?? composerShortcutCommands(input.composerRef)[command];
    if (!run) return;
    if (!inSideChatPane) popupOwner = null;
    if (run({ event }) === false) return;
    event.preventDefault();
    event.stopPropagation();
  });
  const dismissFind = useStableCallback((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !input.findActive || event.defaultPrevented || event.isComposing || event.keyCode === 229 || isPaletteOpen() || (sideChatOwnerFor(event.target) !== null) !== embedded) return;
    const context = input.getContext(event.target);
    if (context.modelPickerOpen) return;
    event.preventDefault();
    event.stopPropagation();
    input.closeFind();
  });
  const handleSideChatShortcut = useStableCallback((event: KeyboardEvent, pane: HTMLElement) => {
    if (event.defaultPrevented || isPaletteOpen()) return;
    if (sideChatOwnerFor(event.target) !== pane || !isSideChatCommandTarget(event.target)) return;
    const command = keyCommandOf(event, { matchCommand: (candidate) => SIDE_CHAT_OWN_COMMANDS.has(candidate) || COMPOSER_SHORTCUT_COMMANDS.has(candidate), context: () => input.getContext(event.target) });
    let run: ChatShortcutHandler | undefined;
    if (command && SIDE_CHAT_OWN_COMMANDS.has(command)) run = input.commands[command];
    else if (command && (isInsideComposerFloatingLayer(event.target) || (event.target instanceof Node && composerElement?.contains(event.target)))) run = composerShortcutCommands(input.composerRef)[command];
    if (!run || run({ event }) === false) return;
    event.preventDefault();
    event.stopPropagation();
  });
  useEffect(() => {
    const pane = embedded ? (composerElement?.closest<HTMLElement>('[data-side-chat-pane]') ?? null) : null;
    const target: Pick<HTMLElement, 'addEventListener' | 'removeEventListener'> | null = embedded ? pane : window;
    if (!target) return;
    if (pane) {
      if (embeddedPanes.size === 0) {
        window.addEventListener('focusin', onPopupOwnerEvent, true);
        window.addEventListener('pointerdown', onPopupOwnerEvent, true);
      }
      embeddedPanes.add(pane);
      trackPopupOwner(document.activeElement);
    }
    const onKeyDownCapture = (event: KeyboardEvent) => (pane ? handleSideChatShortcut(event, pane) : handleShortcut(event));
    const onKeyDown = (event: KeyboardEvent) => dismissFind(event);
    window.addEventListener('keydown', onKeyDownCapture, true);
    target.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDownCapture, true);
      target.removeEventListener('keydown', onKeyDown);
      if (pane) {
        embeddedPanes.delete(pane);
        if (popupOwner === pane) popupOwner = null;
        if (embeddedPanes.size === 0) {
          window.removeEventListener('focusin', onPopupOwnerEvent, true);
          window.removeEventListener('pointerdown', onPopupOwnerEvent, true);
        }
      }
    };
  }, [composerElement, embedded, handleShortcut, dismissFind, handleSideChatShortcut]);
}
