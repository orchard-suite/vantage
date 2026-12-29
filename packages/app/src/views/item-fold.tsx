/**
 * A fold of an item's page (VAN-5084): one line that names a part of the
 * page, how much it holds, and its newest or first words, and opens on a
 * press. History, lesser facts, and side notes fold, so the page shows the
 * work and its one card first. A fold a person opened stays open, on every
 * item and every device, until they shut it: the open ones are kept with
 * their settings.
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { send } from '../lib/api.ts';
import { useFrame } from '../lib/frame.ts';

/** The folds open now, once the page has read them from the person's settings. */
let held: readonly string[] | undefined;
const heard = new Set<() => void>();
const listen = (f: () => void): (() => void) => {
  heard.add(f);
  return () => heard.delete(f);
};

/** How many open folds a person's settings keep; the oldest gives way. */
const KEPT = 40;

/** Opens or shuts a fold, and keeps it. A save that fails costs only the memory of it. */
function keep(id: string, on: boolean): void {
  const rest = (held ?? []).filter((x) => x !== id);
  held = on ? [...rest, id].slice(-KEPT) : rest;
  for (const f of heard) f();
  send('PUT', '/api/v1/me/prefs', { 'item.folds': held }).catch(() => undefined);
}

/** Which folds are open, and the press that opens or shuts one. */
export function useFolds(): { readonly open: (id: string) => boolean; readonly set: (id: string, on: boolean) => void } {
  const saved = useFrame().shell.prefs['item.folds'];
  held ??= saved;
  const now = useSyncExternalStore(listen, () => held ?? saved);
  return { open: (id) => now.includes(id), set: keep };
}

/** Whether the address names this part of the page, as a link to it does. */
const named = (anchor: string): boolean => typeof location !== 'undefined' && location.hash === `#${anchor}`;

export function Fold({ id, anchor = id, title, n, right, holds, lead, children }: { /** The name its open state is kept by. */ readonly id: string; /** Its place on the page, for a link to it. */ readonly anchor?: string; readonly title: string; readonly n?: number | undefined; /** What it says while it is shut: its newest or first words. */ readonly right?: string | undefined; /** The places inside it a link may name, which open it too. */ readonly holds?: readonly string[]; /** What stands under its line whether it is open or shut. */ readonly lead?: ReactNode; readonly children: ReactNode }) {
  const folds = useFolds();
  // A link to it opens it for this visit, and changes nothing the person kept.
  const at = [anchor, ...(holds ?? [])].join(' ');
  const [linked, setLinked] = useState(() => at.split(' ').some(named));
  useEffect(() => {
    const look = (): void => setLinked((was) => was || at.split(' ').some(named));
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, [at]);
  const open = folds.open(id) || linked;
  const press = (): void => {
    setLinked(false);
    folds.set(id, !open);
  };
  return (
    <section className={open ? 'fo open' : 'fo'} id={anchor} data-sprout-panel={title}>
      <h2 className="fo-h">
        <button type="button" className="fo-b" aria-expanded={open} aria-controls={`${anchor}-in`} onClick={press}>
          <i className="fo-caret" aria-hidden="true" />
          <span className="fo-t">{title}</span>
          {n ? <span className="fo-n">{n}</span> : null}
          {right && !open ? <span className="fo-r">{right}</span> : null}
        </button>
      </h2>
      {lead}
      {open ? (
        <div className="fo-in" id={`${anchor}-in`}>
          {children}
        </div>
      ) : null}
    </section>
  );
}
