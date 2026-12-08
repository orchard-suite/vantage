// upstream: t3code apps/web/src/components/chat/useFocusComposerOnThreadOpen.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * A reader with a keyboard starts typing at once, on the new chat and on
 * each conversation opened. A field the person is typing in elsewhere, such
 * as a title being renamed, keeps its focus.
 */
import { useEffect } from 'react';
import { TYPE_TO_FOCUS_EDITABLE_SELECTOR } from './focus-redirect.ts';

const hasFinePointer = (): boolean => typeof window !== 'undefined' && (window.matchMedia?.('(pointer: fine)').matches ?? true);

export function useFocusComposerOnThreadOpen(threadKey: string | null, root: HTMLElement | null, enabled: boolean, focusComposer: () => void): void {
  useEffect(() => {
    if (threadKey === null || !enabled || !root || !hasFinePointer()) return;
    const active = root.ownerDocument.activeElement;
    const box = root.querySelector('[data-chat-message-box="true"]');
    if (active instanceof Element && active.matches(TYPE_TO_FOCUS_EDITABLE_SELECTOR) && !box?.contains(active)) return;
    focusComposer();
  }, [threadKey, root, enabled, focusComposer]);
}
