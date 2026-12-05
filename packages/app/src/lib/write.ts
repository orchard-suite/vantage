/**
 * One control's write through the hub's API: it keeps one idempotency key
 * until the write fails, so a double click lands once, then reads the page
 * and the frame again. A refusal leaves the hub's own words for the
 * control to show.
 */
import { useCallback, useRef, useState } from 'react';
import { send } from './api.ts';
import { useActs } from './acts.tsx';

export interface Write {
  /** Sends the write; true when it landed. `after` runs on its answer in place of reading the page again. */
  readonly run: <T = Record<string, unknown>>(method: string, url: string, body: unknown, after?: (answer: T) => void | Promise<void>) => Promise<boolean>;
  readonly error: string | null;
  readonly busy: boolean;
  readonly fail: (words: string) => void;
}

export function useWrite(): Write {
  const { refresh } = useActs();
  const key = useRef<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T = Record<string, unknown>>(method: string, url: string, body: unknown, after?: (answer: T) => void | Promise<void>): Promise<boolean> => {
      key.current ??= crypto.randomUUID();
      setBusy(true);
      setError(null);
      try {
        const answer = await send<T>(method, url, body, { 'idempotency-key': key.current });
        key.current = undefined;
        await (after ? after(answer) : refresh());
        return true;
      } catch (e) {
        key.current = undefined;
        setError(e instanceof Error ? e.message : 'That did not land; try again.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );
  const fail = useCallback((words: string) => setError(words), []);
  return { run, error, busy, fail };
}
