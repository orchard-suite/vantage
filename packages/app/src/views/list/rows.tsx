/**
 * The list engine's row views: List (sections by group, a row per thing,
 * its properties at the right) and Table (a column per property). Every row
 * opens in the peek, but one the reader may not open; a row a person may order drags to
 * its place. Each cell sits in a named grid column (look.ts), so a row can
 * never hand its title the width of another cell.
 */
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import type { Group, ListRow } from '../../../../hub/src/web/list/model.ts';
import { grouped } from '../../../../hub/src/web/list/model.ts';
import { Icon } from '../../kit/icon.tsx';
import { Ring } from '../../kit/marks.tsx';
import { rowKeyAct, useList } from './acts.tsx';
import { CellView, MarkView, PropCells, RowKey, SubLine } from './cells.tsx';

/** What a row carries for the peek: a click or Enter opens it there; a link, a button, or a box inside keeps its own act. */
export function usePeekRow(r: ListRow) {
  const l = useList();
  if (r.closed) return { 'data-key': r.key };
  return {
    tabIndex: 0,
    'data-peek': r.href,
    'data-key': r.key,
    ...(l.peek === r.href ? { 'aria-current': 'true' as const } : {}),
    onClick: (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('a,button,input,label')) return;
      e.preventDefault();
      l.open(r.href);
    },
    onKeyDown: (e: KeyboardEvent) => {
      const act = e.target === e.currentTarget && !e.metaKey && !e.ctrlKey && !e.altKey ? rowKeyAct(l, r, e.key) : null;
      if (act) {
        e.preventDefault();
        e.stopPropagation();
        return act();
      }
      if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== e.currentTarget || l.peek === r.href) return;
      e.preventDefault();
      e.stopPropagation();
      l.open(r.href);
    },
  };
}

export function PickBox({ r }: { readonly r: ListRow }) {
  const l = useList();
  return <input className="wb-pick" type="checkbox" checked={l.picked.has(r.key)} onChange={(e) => l.pick(r.key, e.target.checked)} aria-label={`Select ${r.key}`} />;
}

/** One row of a list. */
export function Row({ r, group }: { readonly r: ListRow; readonly group?: Group }) {
  const l = useList();
  const { className, ...drag } = l.row(r, group);
  return (
    <div className={`ls-row${r.quiet ? ' quiet' : ''}${className}`} role="listitem" {...usePeekRow(r)} {...drag}>
      {l.src.pick ? (
        <span className="ls-pick">
          <PickBox r={r} />
        </span>
      ) : null}
      <span className="ls-mark">
        <Ring cls={r.cls} look={r.look} />
      </span>
      <span className="ls-key">
        <RowKey r={r} />
      </span>
      <span className="ls-title">
        <span className="ls-t">{r.title}</span>
        {r.sub ? <SubLine s={r.sub} /> : null}
      </span>
      <span className="ls-props">
        <PropCells r={r} d={l.d} />
      </span>
    </div>
  );
}

export function GroupHead({ g, shown, inline }: { readonly g: Group; readonly shown: number; readonly inline?: boolean }) {
  const n = g.count ?? shown;
  const body = (
    <>
      {g.mark ? <MarkView m={g.mark} /> : null}
      <b>{g.text}</b>
      <span className="n">{n}</span>
      {n > shown ? <span className="muted">{shown} shown</span> : null}
      {g.note ? <span className="muted">{g.note}</span> : null}
    </>
  );
  return inline ? <span className="ls-gh">{body}</span> : <div className="ls-gh">{body}</div>;
}

const More = ({ g, shown }: { readonly g: Group; readonly shown: number }) =>
  g.more && (g.count ?? shown) > shown ? (
    <a className="ls-more" href={g.more.href}>
      {g.more.text}
    </a>
  ) : null;

/** Adds an item under a section, with the values the section stands for, as the board's plus does in its column; none where the section stands for no change. */
function AddRow({ g }: { readonly g?: Group | undefined }) {
  const l = useList();
  if (!l.src.add || (g && g.drop === undefined)) return null;
  return (
    <button type="button" className="btn sm ghost ls-add" onClick={() => l.add(g?.drop)}>
      <Icon name="plus" size={12} />
      {g ? `Add to ${g.text}` : 'Add an item'}
    </button>
  );
}

/** List: a section per group, a row per thing. A grouping of none is one plain list. */
export function ListRows() {
  const l = useList();
  const g = l.src.groupings.find((x) => x.id === l.d.group);
  const parts = grouped(l.src.rows, g).filter((p) => p.rows.length || (g && p.group.count));
  return (
    <div className={`ls ls-list ${l.d.density}`}>
      {parts.map((p) => {
        const { className, ...drop } = l.group(p.group.id, p.group.drop);
        return (
          <section key={p.group.id} className={`ls-group${className}`} {...drop}>
            {g ? <GroupHead g={p.group} shown={p.rows.length} /> : null}
            <div className="ls-rows" role="list">
              {p.rows.map((r) => (
                <Row key={r.key} r={r} group={p.group} />
              ))}
            </div>
            <More g={p.group} shown={p.rows.length} />
            <AddRow g={g ? p.group : undefined} />
          </section>
        );
      })}
      {parts.length ? null : <AddRow />}
    </div>
  );
}

/** Table: a column per property shown, the key and title first; the column the list is ordered by is marked. */
export function TableRows() {
  const l = useList();
  const props = l.d.props.map((id) => l.src.props.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const tracks = ['minmax(80px,max-content)', 'minmax(240px,2fr)', ...props.map((p) => p.track ?? 'minmax(96px,1fr)')];
  return (
    <div className={`ls ls-table ${l.d.density}`}>
      <div className="tb" role="table" aria-label={l.src.label} style={{ '--tb-cols': tracks.join(' ') } as CSSProperties}>
        <div className="tb-r tb-h" role="row">
          <span role="columnheader">Key</span>
          <span role="columnheader">Title</span>
          {props.map((p) => (
            <span key={p.id} role="columnheader" {...(p.id === l.d.order ? { 'aria-sort': 'ascending' as const } : {})}>
              {p.text}
            </span>
          ))}
        </div>
        {l.src.rows.map((r) => (
          <TableRow key={r.key} r={r} props={props.map((p) => p.id)} />
        ))}
      </div>
    </div>
  );
}

function TableRow({ r, props }: { readonly r: ListRow; readonly props: readonly string[] }) {
  const l = useList();
  const { className, ...drag } = l.row(r);
  return (
    <div className={`tb-r${r.quiet ? ' quiet' : ''}${className}`} role="row" {...usePeekRow(r)} {...drag}>
      <span role="cell" className="tb-key">
        {l.src.pick ? <PickBox r={r} /> : null}
        <RowKey r={r} />
      </span>
      <span role="cell" className="tb-title">
        <span className="tb-mark">
          <Ring cls={r.cls} look={r.look} />
        </span>
        <span className="ls-t">{r.title}</span>
      </span>
      {props.map((p) => {
        const c = r.cells[p];
        return (
          <span key={p} role="cell">
            {c ? <CellView c={c} /> : null}
          </span>
        );
      })}
    </div>
  );
}
