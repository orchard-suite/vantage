// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * Copies text and says so for a moment: `copied` is true for two seconds
 * after a copy lands, or for `copiedMs`, then false again. A browser that
 * refuses the copy calls `onError` with why.
 */
import { useEffect, useRef, useState } from 'react';

const COPIED_MS = 2000;

export function useCopy(onError?: (error: Error) => void, copiedMs: number = COPIED_MS): { copy: (text: string) => void; copied: boolean } {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const copy = (text: string): void => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clipboard) {
      onError?.(new Error('This browser does not let a page copy.'));
      return;
    }
    clipboard.writeText(text).then(
      () => {
        if (timer.current !== null) clearTimeout(timer.current);
        setCopied(true);
        timer.current = setTimeout(() => setCopied(false), copiedMs);
      },
      (error: unknown) => onError?.(error instanceof Error ? error : new Error(String(error))),
    );
  };
  return { copy, copied };
}
