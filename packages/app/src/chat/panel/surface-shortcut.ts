// upstream: t3code apps/web/src/lib/surfaceShortcutKey.ts@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The one-letter keys of the panel's launcher, from T3's surface shortcuts:
 * a letter a non-Latin layout types matches by the key under it, and AltGr
 * text stays text.
 */

type SurfaceKeyEvent = Pick<KeyboardEvent, 'key'> & Partial<Pick<KeyboardEvent, 'code' | 'getModifierState'>>;

export function surfaceShortcutKey(event: SurfaceKeyEvent): string | null {
  // AltGr text must stay text even when the browser omits Ctrl and Alt.
  if (event.getModifierState?.('AltGraph') && !/^[a-z0-9]$/i.test(event.key)) return null;
  const typed = event.key.toLowerCase();
  // Preserve Latin layouts, punctuation and dead keys; non-Latin letters/marks use the physical key.
  const physical = /^[\p{L}\p{M}]+$/u.test(typed) && !/\p{Script=Latin}/u.test(typed) ? event.code?.match(/^Key([A-Z])$/)?.[1]?.toLowerCase() : undefined;
  return physical ?? typed;
}

export type SurfaceShortcutEvent = Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'defaultPrevented' | 'isComposing' | 'key' | 'metaKey'> & Partial<Pick<KeyboardEvent, 'code' | 'getModifierState'>>;

/** The launcher's action a bare letter key starts, if one is offered now. */
export function surfaceShortcutActionForKey<const Action extends { available: boolean; shortcut: string }>(actions: readonly Action[], event: SurfaceShortcutEvent): Action | null {
  if (event.defaultPrevented || event.isComposing) return null;
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  const key = surfaceShortcutKey(event);
  return actions.find((action) => action.available && action.shortcut.toLowerCase() === key) ?? null;
}

/** Skip contenteditable=false islands to find their editable host, matching the composer typing guard. */
export function surfaceShortcutTargetsTypingContext(target: { closest(selectors: string): unknown } | null): boolean {
  return target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') != null;
}

// Closed keepMounted popups must stop blocking shortcuts once their exit transition ends.
export const LAUNCHER_SHORTCUT_BLOCKING_LAYERS = ['dialog-popup', 'alert-dialog-popup', 'command-dialog-popup', 'menu-popup', 'select-popup', 'popover-popup', 'combobox-popup', 'autocomplete-popup']
  .map((slot) => `[data-slot="${slot}"]:is([data-open],[data-ending-style])`)
  .concat('[data-context-menu="true"]')
  .join(',');
