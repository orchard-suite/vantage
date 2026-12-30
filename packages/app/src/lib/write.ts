/**
 * One control's write through the hub's API: it keeps one idempotency key
 * until the write fails, so a double click lands once, then reads the page
 * and the frame again. A refusal leaves the hub's own words for the
 * control to show. A control that may send only once, such as an answer,
 * stays shut after it landed on a page that no longer updates. Each write
 * says where its page was read (seen.ts); a form that hides what it writes
 * over is `held`, and says where the page stood when it opened, until a
 * refusal told its writer of a change.
 */
import { use, useCallback, useRef, useState } from 'react';
import { Refused, send } from './api.ts';
import { useActs } from './acts.tsx';
import { useStopped } from './release.ts';
import { MovedFoot, useSeen } from './seen.ts';

export interface Write {
  /** Sends the write; true when it landed. `after` runs on its answer in place of reading the page again. */
  readonly run: <T = Record<string, unknown>>(method: string, url: string, body: unknown, after?: (answer: T) => void | Promise<void>) => Promise<boolean>;
  readonly error: string | null;
  readonly busy: boolean;
  readonly fail: (words: string) => void;
}

export function useWrite({ once = false, held = false }: { readonly once?: boolean; readonly held?: boolean } = {}): Write {
  const { refresh } = useActs();
  const key = useRef<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [landed, setLanded] = useState(false);
  const stopped = useStopped();
  const seen = useSeen();
  const foot = use(MovedFoot);
  const at = useRef({ seen, held, told: false });
  if (!held || !at.current.held || at.current.told) at.current = { seen, held, told: held && at.current.told };
  const run = useCallback(
    async <T = Record<string, unknown>>(method: string, url: string, body: unknown, after?: (answer: T) => void | Promise<void>): Promise<boolean> => {
      key.current ??= crypto.randomUUID();
      setBusy(true);
      setError(null);
      foot?.(null);
      try {
        const answer = await send<T>(method, url, body, { 'idempotency-key': key.current, ...at.current.seen });
        key.current = undefined;
        setLanded(true);
        await (after ? after(answer) : refresh());
        return true;
      } catch (e) {
        key.current = undefined;
        setError(e instanceof Error ? e.message : 'That did not land; try again.');
        // The thing moved on since the page was read: the page reads again, so it offers only what the hub would take now.
        if (e instanceof Refused && e.status === 409) {
          at.current.told = true;
          void refresh().catch(() => undefined);
        }
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh, foot],
  );
  const fail = useCallback((words: string) => setError(words), []);
  return { run, error, busy: busy || (once && landed && stopped), fail };
}
