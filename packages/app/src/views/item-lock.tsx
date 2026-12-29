/**
 * A locked item's one line (VAN-3211): an agent of the hub's works on it,
 * so nothing else changes or starts it until that ends. It says why and
 * how far the agent is, and a person ends the agent with one press, which
 * starts the item too where they may start it. The page reads again while
 * the lock holds, so it opens up by itself.
 */
import { useEffect } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useCardStart } from './start-ask.tsx';

/** How often a page reads again while an agent holds its item. */
export const WATCH_MS = 5_000;

export function LockNote({ m }: { readonly m: ItemModel }) {
  const l = m.locked;
  const { refresh } = useActs();
  const w = useWrite();
  const start = useCardStart(m.key, undefined);
  const on = l !== undefined;
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => void refresh(), WATCH_MS);
    return () => clearInterval(t);
  }, [on]);
  const end = (): void =>
    void w.run('DELETE', `${m.api}/lock`, undefined, async () => {
      if (l?.act === 'start') await start.press();
      await refresh();
    });
  return (
    <>
      {l ? (
        <section className="oi-lock" role="status">
          <Icon name="lock" size={13} />
          <span>
            <b>{l.head}</b> {l.says}
          </span>
          {l.act ? (
            <button type="button" className="btn sm" disabled={w.busy || start.busy} onClick={end}>
              {l.act === 'start' ? 'Stop and start' : 'Stop it'}
            </button>
          ) : null}
        </section>
      ) : null}
      {start.ask}
      <WriteError text={w.error ?? start.error} />
    </>
  );
}
