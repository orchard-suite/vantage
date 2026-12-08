// upstream: t3code apps/web/src/keyboardLayout.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import type { ShortcutKeyboardLayoutMap } from './matching.ts';

interface KeyboardLayoutSource extends Partial<Pick<EventTarget, 'addEventListener' | 'removeEventListener'>> {
  getLayoutMap(): Promise<ShortcutKeyboardLayoutMap>;
}

let keyboardLayoutMap: ShortcutKeyboardLayoutMap | undefined;

export function getKeyboardLayoutMap(): ShortcutKeyboardLayoutMap | undefined {
  return keyboardLayoutMap;
}

/** Option changes the key a Mac types to a symbol; the layout map gives back the letter on that key. */
export function trackKeyboardLayout(keyboard = (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { keyboard?: KeyboardLayoutSource }).keyboard), focusTarget: EventTarget | undefined = typeof window === 'undefined' ? undefined : window): () => void {
  let revision = 0;
  const refresh = async (clearMap: boolean) => {
    const request = ++revision;
    if (clearMap) keyboardLayoutMap = undefined;
    try {
      const layout = await keyboard?.getLayoutMap();
      if (request === revision) keyboardLayoutMap = layout;
    } catch {
      // A browser without the API, or one that blocks it, keeps the fallback.
      if (request === revision) keyboardLayoutMap = undefined;
    }
  };
  const onLayoutChange = () => void refresh(true);
  const onFocus = () => void refresh(false);
  void refresh(true);
  keyboard?.addEventListener?.('layoutchange', onLayoutChange);
  focusTarget?.addEventListener('focus', onFocus);
  return () => {
    revision++;
    keyboardLayoutMap = undefined;
    keyboard?.removeEventListener?.('layoutchange', onLayoutChange);
    focusTarget?.removeEventListener('focus', onFocus);
  };
}
