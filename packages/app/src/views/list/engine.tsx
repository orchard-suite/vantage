/**
 * The list engine in the app (VAN-5017): one component draws any source in
 * any view. Schedule, Ranked, and the Timeline are the roadmap surface,
 * mounted, with the list's picks (VAN-3168);
 * every other view the engine lays out itself, beside the peek. A row opens
 * in the peek, which draws that thing's own page from its model; J and K
 * step, a number makes the peek's move in that place, Enter opens the full
 * page, Esc closes. Below 1100px it lays over the
 * page; on a phone it is a full sheet.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isMounted, VIEW_TEXT, type Display } from '../../../../hub/src/web/list/display.ts';
import type { ListSource } from '../../../../hub/src/web/list/model.ts';
import { fetchPage, pageKey } from '../../lib/api.ts';
import { navigate } from '../../lib/router.ts';
import { Icon } from '../../kit/icon.tsx';
import { Roadmap } from '../../kit/roadmap.tsx';
import { ItemCase } from '../item.tsx';
import { ListProvider, type ListActs } from './acts.tsx';
import { ListRows, TableRows } from './rows.tsx';
import { BoardRows, TreeRows } from './board.tsx';

/** What the peek shows: the page's own view, read from its model. */
function PeekBody({ href }: { readonly href: string }) {
  const q = useQuery({ queryKey: pageKey(href), queryFn: ({ signal }) => fetchPage(href, signal), staleTime: 30_000, retry: false });
  if (q.isPending) return null;
  const f = q.data;
  if (f?.kind === 'page' && f.model.view.kind === 'item') return <ItemCase m={f.model.view.item} />;
  return <p className="none-here">This did not load. Open it on its own page.</p>;
}

function Rows({ view }: { readonly view: Display['view'] }) {
  if (view === 'board') return <BoardRows />;
  if (view === 'table') return <TableRows />;
  if (view === 'tree') return <TreeRows />;
  return <ListRows />;
}

export function ListEngine({ src, d, ...acts }: { readonly src: ListSource; readonly d: Display } & Pick<ListActs, 'picked' | 'pick' | 'clear' | 'say'>) {
  const [peek, setPeek] = useState<string | undefined>(undefined);
  const split = useRef<HTMLDivElement>(null);
  const open = useCallback((href: string) => setPeek(href), []);
  const step = useCallback(
    (dir: number): void => {
      const rows = [...(split.current?.querySelectorAll<HTMLElement>('[data-peek]') ?? [])].filter((r) => r.offsetParent !== null);
      const i = rows.findIndex((r) => r.dataset['peek'] === peek);
      const n = rows[Math.max(0, Math.min(rows.length - 1, i + dir))];
      if (!n?.dataset['peek']) return;
      setPeek(n.dataset['peek']);
      n.scrollIntoView({ block: 'nearest' });
    },
    [peek],
  );
  useEffect(() => {
    if (!peek) return;
    const keys = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest?.('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') setPeek(undefined);
      else if (e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        step(e.key === 'j' ? 1 : -1);
      } else if (/^[1-9]$/.test(e.key)) {
        // A number makes the peek's move in that place, as the reader sees it numbered.
        const move = split.current?.querySelectorAll<HTMLButtonElement>('.peek-b .it-moves > button:not([disabled])')[Number(e.key) - 1];
        if (!move) return;
        e.preventDefault();
        move.click();
      } else if (e.key === 'Enter' && !t?.closest?.('[data-peek]')) navigate(peek);
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, [peek, step]);

  if (isMounted(d.view)) {
    const m = src.mount?.[d.view];
    return m ? <Roadmap m={m} {...(m.pick ? { picked: acts.picked, pick: acts.pick } : {})} /> : <p className="none-here">This list has no {VIEW_TEXT[d.view].toLowerCase()}.</p>;
  }
  if (!src.rows.length) return <p className="none-here" dangerouslySetInnerHTML={{ __html: src.empty.html }} />;
  return (
    <ListProvider src={src} d={d} peek={peek} open={open} {...acts}>
      <div className={`work-split${peek ? ' peek-on' : ''}`} ref={split}>
        <div className="peek-host" data-view={d.view}>
          <Rows view={d.view} />
          {src.moreHref ? (
            <a className="ls-earlier" href={src.moreHref}>
              {src.more}
            </a>
          ) : src.more && src.total > src.rows.length ? (
            <p className="none-here">{src.more}</p>
          ) : null}
        </div>
        <aside className="peek" aria-label="Peek" tabIndex={-1}>
          <div className="peek-h">
            <button type="button" className="ib" aria-label="Previous" onClick={() => step(-1)}>
              <Icon name="left" size={14} />
            </button>
            <button type="button" className="ib" aria-label="Next" onClick={() => step(1)}>
              <Icon name="right" size={14} />
            </button>
            <span className="sp" />
            <a className="btn sm" href={peek ?? '#'}>
              <Icon name="enter" size={14} />
              Open
            </a>
            <button type="button" className="ib" aria-label="Close" onClick={() => setPeek(undefined)}>
              <Icon name="close" size={14} />
            </button>
          </div>
          <div className="peek-b" aria-live="polite">
            {peek ? <PeekBody href={peek} /> : null}
          </div>
        </aside>
      </div>
    </ListProvider>
  );
}
