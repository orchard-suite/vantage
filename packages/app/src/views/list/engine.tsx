/**
 * The list engine in the app (VAN-5017): one component draws any source in
 * any view. Schedule, Ranked, and the Timeline are the roadmap surface,
 * mounted, with the list's picks (VAN-3168);
 * every other view the engine lays out itself, beside the peek. A row opens
 * in the peek (peek.tsx). Below 1100px it lays over the page; on a phone it
 * is a full sheet.
 */
import { useCallback, useRef, useState } from 'react';
import { isMounted, VIEW_TEXT, type Display } from '../../../../hub/src/web/list/display.ts';
import type { ListSource } from '../../../../hub/src/web/list/model.ts';
import { Roadmap } from '../../kit/roadmap.tsx';
import { ListProvider, type ListActs } from './acts.tsx';
import { Peek, stepIn, usePeekKeys } from './peek.tsx';
import { ListRows, TableRows } from './rows.tsx';
import { BoardRows, TreeRows } from './board.tsx';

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
  usePeekKeys(split, peek, setPeek);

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
        <Peek href={peek} step={(dir) => stepIn(split.current, peek, dir, open)} close={() => setPeek(undefined)} />
      </div>
    </ListProvider>
  );
}
