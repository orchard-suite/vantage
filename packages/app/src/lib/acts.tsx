/**
 * What a page may ask of the app around it: an act by name (the top bar's
 * `create:<form>[:<space>[:<folder id>]]`), a short word in the toast, and a fresh read of
 * the page and the frame after a change. The App provides it; a test draws
 * a page with its own.
 */
import { Alert } from '../kit/alert.tsx';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { CreateOpen } from '../frame/create.tsx';

export interface Acts {
  readonly act: (name: string) => void;
  /** Opens create, filled in as given. */
  readonly create: (open: CreateOpen) => void;
  readonly say: (text: string) => void;
  /** Reads the page and the frame again, after a change the page made. */
  readonly refresh: () => Promise<void>;
}

const quiet: Acts = { act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => undefined };

export const ActsContext = createContext<Acts>(quiet);

export const useActs = (): Acts => useContext(ActsContext);

/** The toast's words, which leave on their own after a few seconds. */
export function useToast(): { readonly text: string | null; readonly say: (text: string) => void } {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const say = useCallback((t: string): void => {
    clearTimeout(timer.current);
    setText(t);
    timer.current = setTimeout(() => setText(null), 3500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { text, say };
}

export function Toast({ text }: { readonly text: string | null }) {
  return (
    <div className="toast-float" hidden={text === null}>
      {text !== null ? (
        <Alert tone="ok" live>
          {text}
        </Alert>
      ) : null}
    </div>
  );
}
