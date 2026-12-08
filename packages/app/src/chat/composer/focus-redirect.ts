// upstream: t3code apps/web/src/components/chat/composerFocusRedirect.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Whether a key or a paste that lands nowhere in particular belongs in the
 * message box: not one typed into a field, aimed at a control, or made
 * while a dialog or menu is open.
 */
export const TYPE_TO_FOCUS_EDITABLE_SELECTOR = ['input', 'textarea', 'select', '[contenteditable="true"]', '[contenteditable="plaintext-only"]', '[role="textbox"]'].join(',');

const TYPE_TO_FOCUS_INTERACTIVE_SELECTOR = ['button', 'a[href]', 'summary', 'audio[controls]', 'video[controls]', '[role="application"]', '[role="button"]', '[role="checkbox"]', '[role="menuitem"]', '[role="option"]', '[role="radio"]', '[role="switch"]', '[role="tab"]'].join(',');

// Closed popups can stay mounted; match only open or closing layers.
export const TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR = [
  '[role="dialog"][aria-modal="true"]',
  '[data-slot="alert-dialog-popup"]:is([data-open],[data-ending-style])',
  '[data-slot="dialog-popup"]:is([data-open],[data-ending-style])',
  '[data-slot="menu-popup"]:is([data-open],[data-ending-style])',
  '[data-slot="popover-popup"]:is([data-open],[data-ending-style])',
  '[data-slot="combobox-popup"]:is([data-open],[data-ending-style])',
].join(',');

const PENDING_USER_INPUT_OPTIONS_ATTRIBUTE = 'data-pending-user-input-options';
/** The page's own single keys, which the shell names on its root so the box never takes them first. */
export const SURFACE_LAUNCHER_KEYS_ATTRIBUTE = 'data-surface-launcher-keys';

// upstream: t3code apps/web/src/lib/surfaceShortcutKey.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
export function surfaceShortcutKey(event: Pick<KeyboardEvent, 'key'> & Partial<Pick<KeyboardEvent, 'code' | 'getModifierState'>>): string | null {
  // AltGr text must stay text even when the browser omits Ctrl and Alt.
  if (event.getModifierState?.('AltGraph') && !/^[a-z0-9]$/i.test(event.key)) return null;
  const typed = event.key.toLowerCase();
  // Latin layouts, punctuation, and dead keys keep their key; other letters use the physical key.
  const physical = /^[\p{L}\p{M}]+$/u.test(typed) && !/\p{Script=Latin}/u.test(typed) ? event.code?.match(/^Key([A-Z])$/)?.[1]?.toLowerCase() : undefined;
  return physical ?? typed;
}

function isSurfaceLauncherKey(event: KeyboardEvent): boolean {
  const launcherKeys = document.querySelector(`[${SURFACE_LAUNCHER_KEYS_ATTRIBUTE}]`)?.getAttribute(SURFACE_LAUNCHER_KEYS_ATTRIBUTE)?.toLowerCase();
  const key = surfaceShortcutKey(event);
  return key !== null && (launcherKeys?.includes(key) ?? false);
}

export function eventPathContainsSelector(event: Event, selector: string): boolean {
  const path = event.composedPath();
  if (path.length === 0) return event.target instanceof Element && event.target.closest(selector) !== null;
  let lastElement: Element | null = null;
  for (const target of path) {
    if (!(target instanceof Element)) continue;
    if (target.matches(selector)) return true;
    lastElement = target;
  }
  // A real path ends at the root element; a cut-short one falls back to `closest`.
  return lastElement !== null && lastElement.parentElement !== null ? lastElement.closest(selector) !== null : false;
}

// The question card answers its option digits itself, so the box leaves them alone.
function isPendingUserInputOptionKey(event: KeyboardEvent): boolean {
  if (!/^[1-9]$/.test(event.key)) return false;
  const rawCount = document.querySelector(`[${PENDING_USER_INPUT_OPTIONS_ATTRIBUTE}]`)?.getAttribute(PENDING_USER_INPUT_OPTIONS_ATTRIBUTE);
  if (!rawCount) return false;
  const optionCount = Number.parseInt(rawCount, 10);
  return Number.isInteger(optionCount) && Number.parseInt(event.key, 10) <= optionCount;
}

function isKeyClaimedInPath(event: KeyboardEvent): boolean {
  const base = event.key === ' ' ? 'Space' : event.key.toUpperCase();
  const key = event.shiftKey ? `Shift+${base}` : base;
  return event.composedPath().some((target) => target instanceof Element && (target.getAttribute('aria-keyshortcuts')?.split(/\s+/).includes(key) ?? false));
}

export function shouldRedirectInputToComposer(event: Event): boolean {
  if (event.defaultPrevented) return false;
  if (eventPathContainsSelector(event, TYPE_TO_FOCUS_EDITABLE_SELECTOR)) return false;
  if (eventPathContainsSelector(event, TYPE_TO_FOCUS_INTERACTIVE_SELECTOR)) return false;
  return document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) === null;
}

export function shouldTypeToFocusComposer(event: KeyboardEvent): boolean {
  if (event.isComposing) return false;
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.key.length !== 1) return false;
  if (!shouldRedirectInputToComposer(event)) return false;
  if (isSurfaceLauncherKey(event)) return false;
  if (isPendingUserInputOptionKey(event)) return false;
  return !isKeyClaimedInPath(event);
}

export function pasteTextToFocusComposer(event: ClipboardEvent): string | null {
  if (!event.clipboardData || event.clipboardData.files.length > 0) return null;
  if (!shouldRedirectInputToComposer(event)) return null;
  const text = event.clipboardData.getData('text/plain');
  return text.length > 0 ? text : null;
}
