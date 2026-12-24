/**
 * One answer's rows as a dataset on a live card (ORC-0085), in Orrery's
 * grid from the suite's shared kit: its tools on top (the query, every row,
 * the Excel file), the guard's note, the rows, and at the foot how many show
 * and how each column of repeated values shares out every row. On the card
 * it shows the first rows; in the drawer, every row, sorted and grouped as a
 * person picks from a column's header.
 */
import { Fragment, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chip, DataGrid, DistributionBar, MenuItem, MenuSection, Popover, swatch, valueColor, type GridColumn, type GridLine } from '@orchard-suite/ui';
import { rowsPath } from '../../../../hub/src/sprout/paths.ts';
import { cn } from '../ui/cn.ts';
import { atEnd, cellWords, columnKinds, columnWidths, rowsLines, spreadOf, type ColumnKind, type Measure, type RowsView } from './tool-card-data.ts';
import { HowBody, ICON, ToolCardSharedCtx } from './tool-card-parts.tsx';
import { num, productOf, type CallRows, type CallView } from './tool-card.ts';

/** How many rows the card itself shows of an answer. */
export const CARD_ROWS = 10;

type Group = { readonly value: string; readonly count: number };

/**
 * Measures words in the faces the grid draws them in, read from the page's own type, each text once.
 * Until the page's fonts load it measures in the face the browser falls back to, and again once they do.
 */
function useMeasure(): Measure {
  const [fonts, setFonts] = useState(() => document.fonts?.status === 'loaded');
  useEffect(() => {
    if (fonts || !document.fonts) return;
    let live = true;
    void document.fonts.ready.then(() => live && setFonts(true));
    return () => {
      live = false;
    };
  }, [fonts]);
  return useMemo<Measure>(() => {
    const pen = document.createElement('canvas').getContext('2d');
    const root = getComputedStyle(document.documentElement);
    const v = (name: string): string => root.getPropertyValue(name).trim();
    const face = { head: `500 ${v('--fs-s')} ${v('--font')}`, body: `${v('--fs-s')} ${v('--font')}`, code: `${v('--fs-xs')} ${v('--mono')}`, chip: `500 ${v('--fs-xs')} ${v('--font')}` };
    const seen = new Map<string, number>();
    return (text, as) => {
      const key = `${as}\u0000${text}`;
      let w = seen.get(key);
      if (w === undefined) {
        if (pen) pen.font = face[as];
        w = pen ? pen.measureText(text).width : text.length * 7;
        seen.set(key, w);
      }
      return w;
    };
    // Measured again once the fonts load.
  }, [fonts]);
}

/** One cell as Orrery's grid draws its kind: a number with its separators, a chip, a code in mono, an empty cell said so. */
function Cell({ value, kind }: { readonly value: unknown; readonly kind: ColumnKind }) {
  const words = cellWords(value as never);
  if (words === '') return <span className="tc-nil">empty</span>;
  if (kind === 'number') return <>{Number.isFinite(Number(words)) ? Number(words).toLocaleString('en-US', { maximumFractionDigits: 10 }) : words}</>;
  if (kind === 'chip') return <Chip value={words} />;
  if (kind === 'code') return <span className="tc-code-cell">{words}</span>;
  return <>{words}</>;
}

/** The grid of rows: the first ones on the card, every one in the drawer with its header's sort and group. */
function Rows({ d, kinds, limit, label }: { readonly d: CallRows; readonly kinds: readonly ColumnKind[]; readonly limit?: number; readonly label: string }) {
  const [view, setView] = useState<RowsView>({});
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<{ readonly at: number; readonly anchor: HTMLElement } | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const [edge, setEdge] = useState({ over: false, end: false });
  const shown = useMemo(() => (limit ? { ...d, rows: d.rows.slice(0, limit) } : d), [d, limit]);
  const measure = useMeasure();
  // A header in the drawer leaves room for its sort mark.
  const widths = useMemo(() => columnWidths(shown, kinds, measure, limit ? 24 : 42), [shown, kinds, measure, limit]);
  // The first column stays put while the rest scroll when it holds words, as a title does, or a group's heading.
  const pin = !atEnd(kinds[0] ?? 'text') || view.group !== undefined;
  const columns: GridColumn[] = d.columns.map((_, i) => ({ id: `c${i}`, width: widths[i] ?? 96, end: atEnd(kinds[i] ?? 'text'), pinned: pin && i === 0 }));
  const lines: GridLine<number, Group>[] = useMemo(
    () => (limit ? shown.rows.map((_, at) => ({ kind: 'row' as const, key: `r${at}`, depth: 0, row: at })) : rowsLines(d, kinds, view, folded).map((l) => (l.kind === 'group' ? { kind: 'group' as const, key: l.key, depth: 0, folded: folded.has(l.key), group: { value: l.value, count: l.count } } : { kind: 'row' as const, key: l.key, depth: view.group === undefined ? 0 : 1, row: l.at }))),
    [d, shown, kinds, view, folded, limit],
  );
  const edgeOf = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const over = el.scrollWidth > el.clientWidth + 1;
    setEdge({ over, end: over && el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 });
  }, []);
  useLayoutEffect(edgeOf, [edgeOf, widths]);
  const sorts = !limit;
  const head = (c: GridColumn, i: number): ReactNode => {
    const name = d.columns[i] ?? '';
    if (!sorts) return <span className="tc-hp"><span className="oui-head-title">{name}</span></span>;
    const sorted = view.sort?.column === i;
    return (
      <button type="button" className="tc-th oui-head-button" aria-haspopup="menu" onClick={(e) => setMenu({ at: i, anchor: e.currentTarget })}>
        <span className="oui-head-title">{name}</span>
        {sorted ? (view.sort?.desc ? ICON.down : ICON.up) : null}
      </button>
    );
  };
  return (
    <div className={cn('tc-og', edge.over && 'tc-over', edge.end && 'tc-end')}>
      <DataGrid<number, Group>
        label={label}
        columns={columns}
        lines={lines}
        head={head}
        cell={(at, _c, i) => <Cell value={(limit ? shown : d).rows[at]?.[i]} kind={kinds[i] ?? 'text'} />}
        group={(g, _l, _c, i) =>
          i === 0 ? (
            <span className="oui-group-head">
              <span className="oui-group-value">{g.value === '' ? 'empty' : g.value}</span> <span className="oui-group-span">{num(g.count)}</span>
            </span>
          ) : null
        }
        onFold={(l) => setFolded((was) => (was.has(l.key) ? new Set([...was].filter((k) => k !== l.key)) : new Set([...was, l.key])))}
        sort={(c) => {
          const i = columns.indexOf(c);
          return view.sort?.column === i ? (view.sort.desc ? 'descending' : 'ascending') : undefined;
        }}
        tree={view.group !== undefined}
        onRoom={edgeOf}
        cellTitle={(at, _c, i) => cellWords((limit ? shown : d).rows[at]?.[i]) || undefined}
        scrollRef={scroller}
        onScroll={edgeOf}
      />
      {menu ? (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)} menu label={`${d.columns[menu.at]} column`} width={220}>
          <MenuSection title="Sort" />
          {[false, true].map((desc) => (
            <MenuItem key={String(desc)} check="radio" active={view.sort?.column === menu.at && view.sort.desc === desc} onClick={() => (setView((v) => ({ ...v, sort: { column: menu.at, desc } })), setMenu(null))}>
              {atEnd(kinds[menu.at] ?? 'text') ? (desc ? 'High to low' : 'Low to high') : desc ? 'Z to A' : 'A to Z'}
            </MenuItem>
          ))}
          {view.sort ? (
            <MenuItem onClick={() => (setView(({ sort: _s, ...v }) => v), setMenu(null))}>Answer's order</MenuItem>
          ) : null}
          <MenuSection title="Group" />
          <MenuItem check="checkbox" active={view.group === menu.at} onClick={() => (setFolded(new Set()), setView(({ group, ...v }) => (group === menu.at ? v : { ...v, group: menu.at })), setMenu(null))}>
            Group by {d.columns[menu.at]}
          </MenuItem>
        </Popover>
      ) : null}
    </div>
  );
}

/** How each column of repeated values shares out every row, and what every row holds alike. */
function Spread({ d, kinds }: { readonly d: CallRows; readonly kinds: readonly ColumnKind[] }) {
  const { shares, every } = spreadOf(d, kinds);
  const tone = (value: string | null): string => (value === null ? 'var(--oui-share-none)' : swatch(valueColor(undefined, value)));
  return (
    <>
      {shares.length ? (
        <>
          <div className="tc-sprt">Spread across all {num(d.rows.length)} rows</div>
          <div className="tc-spr">
            {shares.map((s) => (
              <Fragment key={s.column}>
                <span className="tc-nm">{s.column}</span>
                <DistributionBar dist={{ buckets: s.parts.map((p) => ({ value: p.value, label: p.value ?? 'empty', count: p.count })), other: 0 }} total={d.rows.length} colorOf={(value) => valueColor(undefined, value)} />
                <div className="tc-keys">
                  {s.parts.map((p) => (
                    <span key={p.value ?? ''}>
                      <i style={{ background: tone(p.value) }} />
                      {p.value ?? 'empty'} <em>{num(p.count)}</em>
                    </span>
                  ))}
                </div>
              </Fragment>
            ))}
          </div>
        </>
      ) : null}
      {every.length ? (
        <div className="tc-every">
          Every row:
          {every.map((e, i) => (
            <span key={e.column}>
              {i > 0 ? <span className="tc-sep">·</span> : null}
              {e.column} <b>{e.value}</b>
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}

const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** How many rows show of how many, and whether the product holds more than it answered. */
function Count({ v, d, shown }: { readonly v: CallView; readonly d: CallRows; readonly shown: number }) {
  const all = d.whole ? d.rows.length : (d.of ?? d.rows.length);
  return (
    <span>
      {shown < all ? (
        <>
          Showing <b>{num(shown)}</b> of <b>{num(all)}</b>
        </>
      ) : d.whole ? (
        <>
          All <b>{num(all)}</b> rows
        </>
      ) : (
        <>
          First <b>{num(shown)}</b> rows
        </>
      )}
      {d.more ? `. ${sentence(productOf(v.card))} holds more: a narrower question reads them.` : ''}
    </span>
  );
}

/** One answer's rows: on the card, its first rows with its tools; in the drawer, every row. */
export function Dataset({ v, inline }: { readonly v: CallView & { readonly rows: CallRows }; readonly inline: boolean }) {
  const { conversationId, openRows } = use(ToolCardSharedCtx);
  const [query, setQuery] = useState(false);
  const d = v.rows;
  const kinds = useMemo(() => columnKinds(d), [d]);
  const shown = inline ? Math.min(CARD_ROWS, d.rows.length) : d.rows.length;
  const label = v.card.title ?? v.card.label;
  return (
    <div className="tc-ds">
      <div className="tc-dsh">
        {inline ? null : (
          <span>
            <b>{num(d.rows.length)}</b> {d.rows.length === 1 ? 'row' : 'rows'}
          </span>
        )}
        <span className="tc-tools">
          <button type="button" className="tc-tb" aria-expanded={query} onClick={() => setQuery((was) => !was)}>
            {ICON.query}Query
          </button>
          {inline && d.whole ? (
            <>
              <button type="button" className="tc-tb" onClick={() => openRows(v)}>
                {ICON.rows}Rows
              </button>
              {conversationId ? (
                <a className="tc-tb" href={rowsPath(conversationId, [v.entry.id])} download data-full>
                  {ICON.excel}Excel
                </a>
              ) : null}
            </>
          ) : null}
        </span>
      </div>
      {v.masked.length ? (
        <div className="tc-guard">
          {ICON.shield}The guard reads {v.masked.join(' and ')} through its mask: a restricted value shows empty
        </div>
      ) : null}
      {query ? (
        <div className="tc-rq">
          <HowBody v={v} />
        </div>
      ) : null}
      <Rows d={d} kinds={kinds} label={`Rows of ${label}`} {...(inline ? { limit: CARD_ROWS } : {})} />
      <div className="tc-dsf">
        <Count v={v} d={d} shown={shown} />
        {d.whole ? <Spread d={d} kinds={kinds} /> : null}
      </div>
    </div>
  );
}
