// upstream: t3code apps/web/src/components/chat/ChatComposer.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * On a phone the box folds to one row while nobody types in it: a draft of
 * one line and its send button. A tap opens it with the caret at the end.
 * A draft that wraps or holds a new line, and a question Sprout asks, keep it
 * open. Focus that moves to a control of the box keeps it open too.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useMediaQuery } from '../lib/use-media-query.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { isInsideRestingComposerControlScope } from './event-scope.ts';
import { useComposerMultilinePrompt } from './use-multiline-prompt.ts';

export interface MobileCollapse {
  readonly collapsed: boolean;
  readonly observeBody: (body: HTMLElement | null) => (() => void) | undefined;
  readonly onFocus: () => void;
  readonly onBlur: () => void;
  readonly expand: () => void;
}

export function useMobileComposerCollapse(input: { readonly surface: RefObject<HTMLElement | null>; readonly focusAtEnd: () => void; readonly prompt: string; readonly holdOpen: boolean }): MobileCollapse {
  const isMobileViewport = useMediaQuery('max-sm');
  const [focused, setFocused] = useState(false);
  const [hasWrappedPrompt, observeBody] = useComposerMultilinePrompt();
  const blurFrame = useRef<number | null>(null);
  const expandFrames = useRef<number[]>([]);
  const expanding = useRef(false);
  const collapsed = isMobileViewport && !focused && !input.prompt.includes('\n') && !hasWrappedPrompt && !input.holdOpen;

  const cancelBlur = (): void => {
    if (blurFrame.current !== null) window.cancelAnimationFrame(blurFrame.current);
    blurFrame.current = null;
  };
  const onBlur = useStableCallback((): void => {
    if (!isMobileViewport || expanding.current) return;
    cancelBlur();
    blurFrame.current = window.requestAnimationFrame(() => {
      blurFrame.current = null;
      if (expanding.current) return;
      const active = document.activeElement;
      if (isInsideRestingComposerControlScope(active)) return;
      if (active instanceof Node && input.surface.current?.contains(active)) return;
      setFocused(false);
    });
  });
  const expand = useStableCallback((): void => {
    cancelBlur();
    for (const frame of expandFrames.current) window.cancelAnimationFrame(frame);
    expanding.current = true;
    setFocused(true);
    expandFrames.current = [
      window.requestAnimationFrame(() => {
        input.focusAtEnd();
        expandFrames.current.push(
          window.requestAnimationFrame(() => {
            expanding.current = false;
          }),
        );
      }),
    ];
  });
  const onFocus = useStableCallback((): void => {
    cancelBlur();
    setFocused(true);
  });

  useEffect(
    () => () => {
      cancelBlur();
      for (const frame of expandFrames.current) window.cancelAnimationFrame(frame);
    },
    [],
  );

  return { collapsed, observeBody, onFocus, onBlur, expand };
}
