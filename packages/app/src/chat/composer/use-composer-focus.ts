// upstream: t3code apps/web/src/components/chat/useComposerFocus.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** Puts the caret at the end of the box, now or after the frame a control closes in. */
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from './focus-redirect.ts';
import type { ComposerHandleRef } from './handle-context.ts';

export function useComposerFocus(composerRef: ComposerHandleRef) {
  const focusComposer = useStableCallback(() => {
    composerRef.current?.focusAtEnd();
  });
  const scheduleComposerFocus = useStableCallback(() => {
    window.requestAnimationFrame(() => {
      // A menu that stays open through its own changes keeps focus.
      if (document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) === null) focusComposer();
    });
  });
  return { focusComposer, scheduleComposerFocus };
}
