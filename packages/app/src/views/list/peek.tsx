/**
 * The peek beside a list (VAN-5017): the panel that draws a row's own page
 * from its model, and the keys that work it. J and K step, a number makes
 * the peek's move in that place, Enter opens the full page, Esc closes.
 */
import { useEffect, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchPage, pageKey } from '../../lib/api.ts';
import { typing } from '../../lib/keys.ts';
import { SeenContext, useShown } from '../../lib/seen.ts';
import { navigate } from '../../lib/router.ts';
import { Icon } from '../../kit/icon.tsx';
import { AskedCase } from '../asked.tsx';
import { ItemCase } from '../item.tsx';

/** What the peek shows: the page's own view, read from its model. */
function PeekBody({ href }: { readonly href: string }) {
  const q = useQuery({ queryKey: pageKey(href), queryFn: ({ signal }) => fetchPage(href, signal), staleTime: 30_000, retry: false });
  const f = q.data;
  const seen = f?.kind === 'page' ? f.seen : undefined;
  useShown(seen);
  if (q.isPending) return null;
  if (f?.kind === 'page' && f.model.view.kind === 'item')
    return (
      <SeenContext value={seen}>
        <ItemCase m={f.model.view.item} ask={f.model.view.ask} />
      </SeenContext>
    );
  if (f?.kind === 'page' && f.model.view.kind === 'asked')
    return (
      <SeenContext value={seen}>
        <AskedCase m={f.model.view.ask} />
      </SeenContext>
    );
  return <p className="none-here">This did not load. Open it on its own page.</p>;
}

/** The rows of a list a peek steps through, each named by the page it opens. */
const rowsIn = (list: HTMLElement | null): HTMLElement[] => [...(list?.querySelectorAll<HTMLElement>('[data-peek]') ?? [])].filter((r) => r.offsetParent !== null);

/** The row before or after the open one, opened. */
export function stepIn(list: HTMLElement | null, peek: string | undefined, dir: number, open: (href: string) => void): void {
  const rows = rowsIn(list);
  const i = rows.findIndex((r) => r.dataset['peek'] === peek);
  const next = rows[Math.max(0, Math.min(rows.length - 1, i + dir))];
  if (!next?.dataset['peek']) return;
  open(next.dataset['peek']);
  next.scrollIntoView({ block: 'nearest' });
}

/** The keys of an open peek. */
export function usePeekKeys(list: RefObject<HTMLElement | null>, peek: string | undefined, open: (href: string | undefined) => void): void {
  useEffect(() => {
    if (!peek) return;
    const keys = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || typing(t) || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') open(undefined);
      else if (e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        stepIn(list.current, peek, e.key === 'j' ? 1 : -1, open);
      } else if (/^[1-9]$/.test(e.key)) {
        // A number makes the peek's move in that place, as the reader sees it numbered.
        const move = list.current?.querySelectorAll<HTMLButtonElement>('.peek-b .nw-acts > button:not([disabled])')[Number(e.key) - 1];
        if (!move) return;
        e.preventDefault();
        move.click();
      } else if (e.key === 'Enter' && !t?.closest?.('[data-peek],a,button')) navigate(peek);
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, [peek, open]);
}

/** The panel: the way to the row before and after, to the full page, and out. */
export function Peek({ href, step, close, className = 'peek' }: { readonly href: string | undefined; readonly step: (dir: number) => void; readonly close: () => void; readonly className?: string }) {
  return (
    <aside className={className} aria-label="Peek" tabIndex={-1}>
      <div className="peek-h">
        <button type="button" className="ib" aria-label="Previous" onClick={() => step(-1)}>
          <Icon name="left" size={14} />
        </button>
        <button type="button" className="ib" aria-label="Next" onClick={() => step(1)}>
          <Icon name="right" size={14} />
        </button>
        <span className="sp" />
        <a className="btn sm" href={href ?? '#'}>
          <Icon name="enter" size={14} />
          Open
        </a>
        <button type="button" className="ib" aria-label="Close" onClick={close}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="peek-b" aria-live="polite">
        {href ? <PeekBody href={href} /> : null}
      </div>
    </aside>
  );
}
