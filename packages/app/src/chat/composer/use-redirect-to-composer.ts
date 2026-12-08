// upstream: t3code apps/web/src/components/chat/usePasteToFocusComposer.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Type-to-focus and paste-to-focus: a letter typed or text pasted while
 * nothing editable has the keyboard (after a click into the conversation,
 * say) goes into the message box instead of being lost.
 */
import { useEffect, type RefObject } from 'react';
import { pasteTextToFocusComposer, shouldTypeToFocusComposer } from './focus-redirect.ts';

export interface RedirectTarget {
  /** Puts the text at the end of the draft and focuses the box; false when the box cannot take it. */
  insertTextAtEnd(text: string): boolean;
  /** Pastes the clipboard at the end of the draft and focuses the box; false when the box cannot take it. */
  pasteTextAtEnd(clipboardData: DataTransfer): boolean;
}

export function useRedirectToComposer(target: RefObject<RedirectTarget | null>, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (!shouldTypeToFocusComposer(event) || target.current?.insertTextAtEnd(event.key) !== true) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const onPaste = (event: ClipboardEvent) => {
      const clipboardData = event.clipboardData;
      if (pasteTextToFocusComposer(event) === null || clipboardData === null || target.current?.pasteTextAtEnd(clipboardData) !== true) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('paste', onPaste, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('paste', onPaste, true);
    };
  }, [enabled, target]);
}
