/**
 * One of the person's settings that a page changes as they use it, such as
 * which folds are open: read from the frame, changed at once on screen, and
 * saved so it follows them to every device. A save that fails costs only
 * the memory of it. A page whose hub draws by the setting waits for the save,
 * then reads itself again.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { PagePrefs } from '../../../hub/src/prefs/model.ts';
import { send } from './api.ts';
import { useFrame } from './frame.ts';

/** What the person changed in this tab, ahead of the frame, which is read again only now and then. */
const held = new Map<keyof PagePrefs, unknown>();
const heard = new Set<() => void>();
const listen = (f: () => void): (() => void) => {
  heard.add(f);
  return () => heard.delete(f);
};

export function usePref<K extends keyof PagePrefs>(name: K): readonly [PagePrefs[K], (next: PagePrefs[K]) => Promise<void>] {
  const saved = useFrame().shell.prefs[name];
  const now = useSyncExternalStore(listen, () => (held.has(name) ? (held.get(name) as PagePrefs[K]) : saved));
  const save = useCallback(
    (next: PagePrefs[K]): Promise<void> => {
      held.set(name, next);
      for (const f of heard) f();
      return send('PUT', '/api/v1/me/prefs', { [name]: next }).then(
        () => undefined,
        () => undefined,
      );
    },
    [name],
  );
  return [now, save];
}
