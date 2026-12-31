/**
 * Who has what (VAN-5048), in the suite's one data grid (ORC-5013): each
 * person on a row of their own with their department, what they used and
 * cost, and a column for each tool, space, or day. A column's name sorts by
 * it. The rows stand under departments or teams where a person asks.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { DataGrid } from '@orchard-suite/ui';
import { paneHref, type Scope } from '../../../../hub/src/web/admin-pane/paths.ts';
import { scoped, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';
import { linesOf, pressed, sortOf, type Heading, type Row } from '../../../../hub/src/web/admin-pane/rows.ts';
import { AppCell, cellSays, columnsOf, Legend, ManyCell, PersonCell, type Col } from './cells.tsx';
import { ReadCell, ReadLegend, ReadMany, readSays, readsColumns, sourceSize } from './reads-cells.tsx';

export type Go = (to: { readonly [K in keyof Scope]?: Scope[K] | undefined }) => void;

/** Under this width the names take less of it, and the rows are tall enough for a finger. */
const NARROW = 560;
const INDENT = 16;
/** What a heading's chevron takes, so a name stands under the heading's own. */
const CHEVRON = 12;

const Chevron = ({ open }: { readonly open: boolean }) => (
  <svg className={open ? 'cv on' : 'cv'} width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <path d="M6 4l4 4-4 4" />
  </svg>
);

export function Grid({ x, go, hidden }: { readonly x: Shown; readonly go: Go; readonly hidden: ReadonlySet<string> }) {
  const { m, s, people } = x;
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [narrow, setNarrow] = useState(false);
  const across = s.across ?? 'tools';
  const reads = across === 'reads' ? m.reads : undefined;
  const by = s.by === 'department' && !m.departments.length ? undefined : s.by;
  const sort = useMemo(() => sortOf(s.sort, across), [s.sort, across]);
  const columns = useMemo(() => (reads ? readsColumns(x, reads, { narrow, hidden, grouped: by === 'department' }) : columnsOf(x, { across, by, narrow, hidden, sort: sort.by })), [x, reads, across, by, narrow, hidden, sort]);
  const lines = useMemo(() => linesOf(x, by, sort, folded), [x, by, sort, folded]);
  // The grid hands back the columns it was given.
  const col = (i: number): Col => columns[i]!;
  const lit = (c: Col): boolean => (c.of === 'tool' && s.tool === c.ref) || (c.of === 'space' && s.space === c.ref);
  const narrowTo = (c: Col): void => go(c.of === 'tool' ? { tool: lit(c) ? undefined : c.ref } : { space: lit(c) ? undefined : c.ref });
  /** A column only the Instructions have. */
  const readsIts = (c: Col): boolean => !!reads && c.of !== 'name' && c.of !== 'dept';
  const open = (r: Row): void => ('person' in r ? go({ sheet: `person:${r.person.id}` }) : undefined);

  const head = (_: unknown, i: number): ReactNode => {
    const c = col(i);
    const on = sort.by === c.id;
    if (c.of === 'source')
      return (
        <a className="hd-b" href={paneHref({ ...s, sheet: `source:${c.ref}` })} title={`Open ${c.name}`}>
          <span>
            {/* On one line: its length stands under it. */}
            {c.name.replaceAll(' ', '\u00a0')}
            <small>{sourceSize(m.reads!, c.ref)}</small>
          </span>
        </a>
      );
    const said = c.of !== 'day' ? c.name : c.day % 5 === 0 || c.day === m.days.length - 1 ? String(c.day + 1) : '';
    return (
      <button type="button" className={`${on ? 'hd-b on' : lit(c) ? 'hd-b lit' : 'hd-b'}${c.of === 'total' ? ' edge' : ''}`} title={c.of === 'day' ? c.name : undefined} aria-label={`Sort by ${c.name}`} onClick={() => go({ sort: pressed(sort, c.id, across) })}>
        <span>{said}</span>
        {on ? <span aria-hidden>{sort.down ? '↓' : '↑'}</span> : null}
      </button>
    );
  };
  return (
    <div className="wg">
      <DataGrid<Row, Heading>
        label="Who has what"
        columns={columns.map(({ id, width, end, pinned }) => ({ id, width, ...(end ? { end } : {}), ...(pinned ? { pinned } : {}) }))}
        lines={lines}
        head={head}
        cell={(r, _c, i) => ('person' in r ? readsIts(col(i)) ? <ReadCell m={m} p={r.person} c={col(i)} /> : <PersonCell m={m} p={r.person} c={col(i)} indent={r.under === undefined ? 0 : CHEVRON + r.under * INDENT} onOpen={() => open(r)} onDept={(dept) => go({ dept })} /> : <AppCell m={m} a={r.app} c={col(i)} note={!columns.some((c) => c.of === 'dept')} />)}
        cellTitle={(r, _c, i) => ('person' in r ? (readsIts(col(i)) ? readSays : cellSays)(m, r.person, col(i)) : col(i).of === 'name' ? r.app.name : undefined)}
        pressable={(r) => 'person' in r}
        onPress={open}
        group={(g, line, _c, i) =>
          i === 0 ? (
            <span className="gn" style={{ paddingLeft: line.depth * INDENT }} title={g.name}>
              <Chevron open={!line.folded} />
              <b>{g.name}</b>
              <small>{g.people.length}</small>
            </span>
          ) : col(i).of === 'dept' ? null : reads ? (
            <ReadMany m={m} people={g.people} c={col(i)} />
          ) : (
            <ManyCell m={m} people={g.people} c={col(i)} />
          )
        }
        onFold={(line) =>
          setFolded((was) => {
            const next = new Set(was);
            if (!next.delete(line.group.id)) next.add(line.group.id);
            return next;
          })
        }
        tree={by !== undefined}
        sort={(c) => (c.id === sort.by ? (sort.down ? 'descending' : 'ascending') : undefined)}
        feet={[{ label: 'Everyone together', cell: (_c, i) => (i === 0 ? (scoped(s) ? 'These people' : 'Everyone') : reads ? <ReadMany m={m} people={people} c={col(i)} /> : <ManyCell m={m} people={people} apart={x.apart} c={col(i)} onTool={() => narrowTo(col(i))} />) }]}
        rowHeight={narrow ? 42 : 31}
        groupHeight={narrow ? 42 : 33}
        onRoom={(w) => setNarrow(w < NARROW)}
        resetKey={[across, by, s.sort, s.dept, s.team, s.person, s.tool, s.space, s.list].join()}
        empty="Nobody here."
      />
      {reads ? <ReadLegend reads={reads} /> : <Legend x={x} across={across} />}
    </div>
  );
}
