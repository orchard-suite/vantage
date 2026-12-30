/**
 * The list engine's two laid-out views. Board: a column per group, a card
 * per row; a person who may change the rows drops a card on a column to
 * change it (a move to that state, or a label set to that value) and drags
 * it up and down to order it. A set-aside column folds to a strip. On a
 * phone one column shows at a time under a row of column tabs. A second
 * grouping draws swimlanes across the columns. A person who may write adds
 * an item in place with a column's or a cell's plus: it is made with the
 * values that cell stands for. Tree: rows under their parents, each parent
 * folding its parts.
 */
import { useState, type CSSProperties } from 'react';
import type { Drop, Group, Grouping, ListRow } from '../../../../hub/src/web/list/model.ts';
import { grouped } from '../../../../hub/src/web/list/model.ts';
import { Icon } from '../../kit/icon.tsx';
import { PersonName } from '../../kit/marks.tsx';
import { dropsFor, useList } from './acts.tsx';
import { CellView, MarkView, PropCells, RowKey, RowMark, RowTagView, SubLine } from './cells.tsx';
import { PickBox, usePeekRow } from './rows.tsx';

/** A column's limit on work in flight, marked when it is past it; a person's move still lands. */
function Limit({ g }: { readonly g: Group }) {
  if (!g.limit) return null;
  const over = g.limit.now > g.limit.most;
  return (
    <span className={`bd-lim${over ? ' over' : ''}`} title={`${g.limit.now} in flight, limit ${g.limit.most}${over ? ': past its limit' : ''}`}>
      {g.limit.now}/{g.limit.most}
    </span>
  );
}

/** The plus that makes an item with a cell's values, when the reader may and the cell stands for a change. */
function Add({ drop, where }: { readonly drop: Group['drop']; readonly where: string }) {
  const l = useList();
  if (!l.src.add || !dropsFor(drop, l.src.add.kind).length) return null;
  return (
    <button type="button" className="bd-add" aria-label={`Add an item to ${where}`} title={`Add an item to ${where}`} onClick={() => l.add(drop)}>
      <Icon name="plus" size={12} />
    </button>
  );
}

/** The properties a card shows as faces at the right end of its last line, where the row shows them: who holds it and who owns it. */
const FACES = ['holder', 'owner'];

/** Who a card is from (VAN-5039): its filer, where that is someone other than the reader. The list says it under its own heading. */
function From({ r }: { readonly r: ListRow }) {
  const l = useList();
  const by = l.d.props.includes('asker') ? r.cells['asker'] : undefined;
  if (by?.kind !== 'person' || by.you) return null;
  return (
    <span className="ls-sub">
      From <PersonName who={by.who} />
    </span>
  );
}

/** A card is the row folded to a column's width: its mark and key, its title and its line under it, then its properties with the faces last. */
function Card({ r, at }: { readonly r: ListRow; readonly at?: Group }) {
  const l = useList();
  const { className, ...drag } = l.row(r, at);
  const has = (only: boolean) => l.d.props.some((p) => p !== 'asker' && FACES.includes(p) === only && (r.brief?.[p] ?? r.cells[p]));
  return (
    <article className={`bd-card${r.quiet ? ' quiet' : ''}${className}`} {...usePeekRow(r)} {...drag}>
      <div className="bd-l1">
        {l.src.pick ? <PickBox r={r} /> : null}
        <RowMark r={r} />
        <RowKey r={r} />
      </div>
      <span className="ls-t">{r.title}</span>
      <From r={r} />
      {r.sub ? <SubLine s={r.sub} /> : null}
      {has(false) || has(true) ? (
        <div className="bd-l3">
          <PropCells r={r} d={l.d} except={[...FACES, 'asker']} />
          <span className="sp" />
          <PropCells r={r} d={l.d} only={FACES} />
        </div>
      ) : null}
    </article>
  );
}

/** The phone's column tabs: one column shows at a time. */
function ColTabs({ parts, on, set }: { readonly parts: readonly { group: Group; rows: ListRow[] }[]; readonly on: string; readonly set: (id: string) => void }) {
  return (
    <div className="bd-tabs" role="tablist" aria-label="Columns">
      {parts.map((p) => (
        <button key={p.group.id} type="button" role="tab" aria-selected={p.group.id === on} onClick={() => set(p.group.id)}>
          <span className="n">{p.group.count ?? p.rows.length}</span>
          <span className="lb">{p.group.text}</span>
        </button>
      ))}
    </div>
  );
}

/** Board: a column per group of the display's grouping, the kind's states when it groups by state. */
export function BoardRows() {
  const l = useList();
  const g = l.src.groupings.find((x) => x.id === l.d.group) ?? l.src.groupings[0];
  const parts = grouped(l.src.rows, g);
  const lanes = l.d.lanes !== 'none' ? l.src.groupings.find((x) => x.id === l.d.lanes) : undefined;
  const first = parts.find((p) => !p.group.folded) ?? parts[0];
  const [col, setCol] = useState(first?.group.id ?? '');
  if (lanes) return <LaneBoard cols={parts} lanes={lanes} />;
  return (
    <div className={`ls ls-board ${l.d.density}`}>
      <ColTabs parts={parts} on={col} set={setCol} />
      <div className="bd" tabIndex={0} aria-label={l.src.label}>
        {parts.map((p) => (
          <Column key={p.group.id} g={p.group} rows={p.rows} on={p.group.id === col} />
        ))}
      </div>
    </div>
  );
}

function Column({ g, rows, on }: { readonly g: Group; readonly rows: readonly ListRow[]; readonly on: boolean }) {
  const l = useList();
  const n = g.count ?? rows.length;
  const { className, ...drop } = l.group(g.id, g.drop);
  const inner = (
    <div className="bd-in">
      <div className="bd-h">
        {g.mark ? <MarkView m={g.mark} /> : null}
        <b>{g.text}</b>
        <span className="n">{n}</span>
        <Limit g={g} />
        <Add drop={g.drop} where={g.text} />
      </div>
      {g.note ? <p className="bd-note">{g.note}</p> : null}
      {rows.length ? rows.map((r) => <Card key={r.key} r={r} at={g} />) : <p className="bd-empty">Nothing here.</p>}
      {g.more && n > rows.length ? (
        <a className="btn sm bd-more" href={g.more.href}>
          {g.more.text}
        </a>
      ) : null}
    </div>
  );
  if (g.folded)
    return (
      <details className={`bd-col bd-fold${on ? ' on' : ''}${className}`} data-col={g.id} open={on || undefined} {...drop}>
        <summary title={`${g.text}, folded`}>
          <Icon name="right" size={12} />
          <span className="vt">
            {g.text} {n}
          </span>
        </summary>
        {inner}
      </details>
    );
  const over = g.limit && g.limit.now > g.limit.most ? ' bd-over' : '';
  return (
    <section className={`bd-col${on ? ' on' : ''}${over}${className}`} data-col={g.id} aria-label={g.text} {...drop}>
      {inner}
    </section>
  );
}

/**
 * A board in swimlanes: the columns once across the top, then a lane per
 * group of the second grouping, a cell per column in each. A card dropped
 * in a cell takes the column's change and the lane's, when the lane stands
 * for one; a person's lane stands for none, since a lane names them by name.
 */
function LaneBoard({ cols, lanes }: { readonly cols: readonly { group: Group; rows: ListRow[] }[]; readonly lanes: Grouping }) {
  const l = useList();
  const [col, setCol] = useState(cols[0]?.group.id ?? '');
  return (
    <div className={`ls ls-board ${l.d.density}`}>
      <ColTabs parts={cols} on={col} set={setCol} />
      <div className="bd bd-lanes" tabIndex={0} aria-label={l.src.label} style={{ '--cols': cols.length } as CSSProperties}>
        {cols.map((c) => (
          <div key={c.group.id} className={`bd-colh bd-col${c.group.id === col ? ' on' : ''}`} data-col={c.group.id}>
            {c.group.mark ? <MarkView m={c.group.mark} /> : null}
            <b>{c.group.text}</b>
            <span className="n">{c.group.count ?? c.rows.length}</span>
            <Limit g={c.group} />
          </div>
        ))}
        {grouped(l.src.rows, lanes)
          .filter((lane) => lane.rows.length)
          .map((lane) => {
            const keys = new Set(lane.rows.map((r) => r.key));
            return [
              <div key={`h-${lane.group.id}`} className="bd-lane-h">
                {lane.group.mark ? <MarkView m={lane.group.mark} /> : null}
                <b>{lane.group.text}</b>
                <span className="n">{lane.rows.length}</span>
              </div>,
              ...cols.map((c) => <LaneCell key={`${lane.group.id}|${c.group.id}`} c={c} lane={lane.group} keys={keys} on={c.group.id === col} />),
            ];
          })}
      </div>
    </div>
  );
}

function LaneCell({ c, lane, keys, on }: { readonly c: { group: Group; rows: ListRow[] }; readonly lane: Group; readonly keys: ReadonlySet<string>; readonly on: boolean }) {
  const l = useList();
  const all = [c.group.drop, lane.drop].flatMap((d): readonly Drop[] => (d === undefined ? [] : 'move' in d || 'label' in d ? [d as Drop] : (d as readonly Drop[])));
  const at: Group = { ...c.group, ...(all.length ? { drop: all } : {}) };
  const { className, ...drop } = l.group(`${lane.id}|${c.group.id}`, all.length ? all : undefined);
  return (
    <div className={`bd-cell bd-col${on ? ' on' : ''}${className}`} data-col={c.group.id} {...drop}>
      {c.rows
        .filter((r) => keys.has(r.key))
        .map((r) => (
          <Card key={r.key} r={r} at={at} />
        ))}
      {all.length ? <Add drop={all} where={`${c.group.text}, ${lane.text}`} /> : null}
    </div>
  );
}

/** Tree: each row under its parent, at any depth, a parent folding its parts; rows whose parent the list does not hold stand at the top. A source that names a grouping for its tree has its top rows laid out in that grouping's groups, each after the first under its name. */
export function TreeRows() {
  const l = useList();
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const keys = new Set(l.src.rows.map((r) => r.key));
  const kids = new Map<string, ListRow[]>();
  for (const r of l.src.rows) {
    const up = r.parent && keys.has(r.parent) && r.parent !== r.key ? r.parent : '';
    if (!kids.has(up)) kids.set(up, []);
    kids.get(up)!.push(r);
  }
  const props = l.d.props.map((id) => l.src.props.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const line = l.src.tree?.line === true;
  // A one-line tree hands its title every pixel the columns leave, and never less than the longest title.
  const tracks = line ? ['minmax(max-content,1fr)', ...props.map((p) => p.line ?? p.track ?? 'max-content')] : ['minmax(280px,3fr)', ...props.map((p) => p.track ?? 'minmax(96px,1fr)')];
  const seen = new Set<string>();
  const rows: { r: ListRow; depth: number; under: readonly string[]; parent: boolean; head?: Group }[] = [];
  const walk = (r: ListRow, depth: number, under: readonly string[], head?: Group): void => {
    if (seen.has(r.key)) return;
    seen.add(r.key);
    const below = kids.get(r.key) ?? [];
    rows.push({ r, depth, under, parent: below.length > 0, ...(head ? { head } : {}) });
    for (const k of below) walk(k, depth + 1, [...under, r.key]);
  };
  const by = l.src.tree ? l.src.groupings.find((g) => g.id === l.src.tree?.group) : undefined;
  // Each group after the first opens with its name, on its first row.
  grouped(kids.get('') ?? [], by).forEach((part, n) => part.rows.forEach((r, i) => walk(r, 0, [], n > 0 && i === 0 ? part.group : undefined)));
  const fold = (key: string): void => setShut((s) => (s.has(key) ? new Set([...s].filter((k) => k !== key)) : new Set([...s, key])));
  return (
    <div className={`ls ls-tree${line ? ' line' : ''} ${l.d.density}`}>
      <div className="tr-tools">
        <button type="button" className="btn sm" onClick={() => setShut(new Set())}>
          Expand all
        </button>
        <button type="button" className="btn sm" onClick={() => setShut(new Set(rows.filter((x) => x.parent).map((x) => x.r.key)))}>
          Collapse all
        </button>
      </div>
      <div className="tb" role="treegrid" aria-label={l.src.label} style={{ '--tb-cols': tracks.join(' ') } as CSSProperties}>
        <div className="tb-r tb-h" role="row">
          <span role="columnheader">{l.src.tree?.head ?? 'Title'}</span>
          {props.map((p) => (
            <span key={p.id} role="columnheader">
              {p.head ?? p.text}
            </span>
          ))}
        </div>
        {rows.flatMap((x) => [
          ...(x.head
            ? [
                <div key={`g-${x.head.id}`} className="tb-r tr-group" role="row">
                  <span role="rowheader" aria-colspan={props.length + 1}>
                    <b>{x.head.text}</b>
                    {x.head.count !== undefined ? <span className="n">{x.head.count}</span> : null}
                    {x.head.note ? <span className="tr-note">{x.head.note}</span> : null}
                  </span>
                </div>,
              ]
            : []),
          <TreeRow key={x.r.key} r={x.r} depth={x.depth} hidden={x.under.some((k) => shut.has(k))} parent={x.parent} open={!shut.has(x.r.key)} fold={() => fold(x.r.key)} props={props.map((p) => p.id)} />,
        ])}
      </div>
    </div>
  );
}

function TreeRow({ r, depth, hidden, parent, open, fold, props }: { readonly r: ListRow; readonly depth: number; readonly hidden: boolean; readonly parent: boolean; readonly open: boolean; readonly fold: () => void; readonly props: readonly string[] }) {
  const l = useList();
  const { className, ...drag } = l.row(r);
  return (
    <div className={`tb-r tr-r${r.quiet ? ' quiet' : ''}${r.strong ? ' tr-strong' : ''}${className}`} role="row" data-depth={depth} style={{ '--depth': depth } as CSSProperties} hidden={hidden} {...usePeekRow(r)} {...drag}>
      <span role="cell" className="tr-title">
        {parent ? (
          <button type="button" className="tr-tog" aria-expanded={open} aria-label={`Fold the parts of ${r.key}`} onClick={fold}>
            <Icon name="chevron" size={12} />
          </button>
        ) : (
          <span className="tr-tog" aria-hidden="true" />
        )}
        <span className="tb-mark">
          <RowMark r={r} />
        </span>
        <span className="tr-words">
          <RowKey r={r} /> <span className="ls-t">{r.title}</span>
          <RowTagView r={r} />
          {r.sub ? <SubLine s={r.sub} /> : null}
        </span>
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
