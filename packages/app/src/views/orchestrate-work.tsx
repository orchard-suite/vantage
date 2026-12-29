/**
 * Work, the second tab of Orchestrate (VAN-3180): every open thing in one
 * table, narrowed by a view or by filters picked from lists, sorted by any
 * column, and picked by its boxes. Requests read by the id each came with,
 * beside the work that answers them. Sorted by the lineup, a row is
 * dragged to its place in it.
 */
import { Fragment, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { FIRST_ROWS } from '../../../hub/src/web/orchestrate-rest.ts';
import { send } from '../lib/api.ts';
import { Icon } from '../kit/icon.tsx';
import { and, asksOnly, COLUMN_WORD, COLUMNS, columnsOf, count, dayText, GROUP_BY_WORD, grouped, groupOf, GROUPS, lineOf, orderOf, plansOf, sizeWord, sorted, sortOf, stateWord, typeWord, type Column, type Names } from './orchestrate-model.ts';
import { Drop, Line, Tick, useOz } from './orchestrate-kit.tsx';
import { Filters, Views } from './orchestrate-filter.tsx';
import { Dock } from './orchestrate-dock.tsx';
import { StartHere } from './orchestrate-start.tsx';
import { picks, usePicks, useViewChange, viewChange } from './orchestrate-visit.ts';

/** Rows drawn before the reader asks for the rest. */
const FIRST = FIRST_ROWS;

function cell(r: WorkRow, c: Column, n: Names, today: string): ReactNode {
  switch (c) {
    case 'title':
      return (
        <>
          <a href={r.href}>{r.title}</a>
          {r.epicItself ? <small>An epic: its work goes in a plan, not the epic itself</small> : null}
          {r.go ? <small>{r.go}</small> : null}
        </>
      );
    case 'key':
    case 'ref':
      return r[c] ?? r.key;
    case 'type':
      return typeWord(r.type);
    case 'priority':
      return r.priority ? r.priority.charAt(0).toUpperCase() + r.priority.slice(1) : '';
    case 'size':
      return sizeWord(r.size);
    case 'state':
      return stateWord(r);
    case 'built':
      return r.built?.length ? r.built.join(', ') : 'Nothing yet';
    case 'plan':
      return and(plansOf(r, n).map((k) => n.plan[k]?.title ?? k)) || (r.epicItself ? '' : 'None');
    case 'program':
      return (r.lane && n.lane.get(r.lane)) || '';
    case 'epic':
      return r.epic ? (n.epic.get(r.epic) ?? r.epic) : '';
    case 'asker':
      return r.asker ?? '';
    case 'tags':
      return (r.tags ?? []).join(', ');
    case 'waits':
      return (r.waits ?? []).join(', ');
    case 'frees':
      return r.frees || '';
    case 'lineup': {
      const at = lineOf(r, n);
      return at === undefined ? '' : at + 1;
    }
    case 'moved':
    case 'created':
      return r[c] ? dayText(r[c], today) : '';
  }
}
const MONO: ReadonlySet<Column> = new Set(['key', 'ref', 'built', 'waits']);

/** How many a group holds. A request beside work is told apart: the plan it stands under holds what came of it, not the request. */
function tally(rows: readonly WorkRow[], asked: boolean): string {
  const asks = asked ? 0 : rows.filter((r) => r.request).length;
  const work = rows.length - asks;
  return [...(work || !asks ? [work.toLocaleString('en-US')] : []), ...(asks ? [count(asks, 'request')] : [])].join(' and ');
}

export function WorkTab() {
  const { p, v, n, today, go, run } = useOz();
  const on = usePicks();
  const [all, setAll] = useState(false);
  const [last, setLast] = useState<string | undefined>(undefined);
  // A narrow page keeps the views in a menu, so the form of the view to change opens there.
  const [viewing, setViewing] = useState(false);
  const menu = useRef<HTMLSpanElement>(null);
  const change = useViewChange();
  useEffect(() => {
    if (change && menu.current?.offsetParent) setViewing(true);
  }, [change]);
  const [spot, setSpot] = useState<{ readonly key: string; readonly side: 'before' | 'after' } | null>(null);
  const asked = asksOnly(v.rows);
  const cols = columnsOf(p.cols, asked);
  const sort = sortOf(p.sort, v.query);
  const order = orderOf(sort, asked);
  const by = groupOf(p.group);
  const list = v.view === 'you' && !sort ? [...v.rows].sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6)) : sorted(v.rows, order, n);
  // A page over much open work holds its first rows as it opens: they are the first only in the order they came in.
  const part = p.work?.rest !== undefined && v.n > v.rows.length;
  const early = part && (!!sort || by !== 'none');
  const shown = early ? [] : all || by !== 'none' ? list : list.slice(0, FIRST);
  const left = early ? 0 : v.n - shown.length;
  const keys = list.map((r) => r.key);
  const every = keys.length > 0 && keys.every((k) => on.has(k));
  const lineup = order.by === 'lineup' && !order.desc && by === 'none' && p.steer !== undefined;
  const pick = (key: string, range: boolean): void => {
    const [a, b] = [last === undefined ? -1 : keys.indexOf(last), keys.indexOf(key)];
    if (range && a >= 0) picks.only([...on, ...keys.slice(Math.min(a, b), Math.max(a, b) + 1)]);
    else picks.toggle([key]);
    setLast(key);
  };
  const drop = (e: DragEvent): void => {
    e.preventDefault();
    const key = e.dataTransfer.getData('text/x-item');
    const at = spot;
    setSpot(null);
    if (!key || !at || at.key === key) return;
    // A row under others in no lineup yet goes last in it.
    const place = n.lineup.has(at.key) ? { [at.side]: at.key } : 'last';
    void run('Moving it', async () => void (await send('POST', `/api/v1/steering/${encodeURIComponent(p.steer!)}/lineup`, { item: key, place })));
  };
  const row = (r: WorkRow) => (
    <tr
      key={r.key}
      className={`${on.has(r.key) ? 'on' : ''}${spot?.key === r.key ? ` ${spot.side}` : ''}`}
      onClick={(e) => ((e.target as HTMLElement).closest('a,button') ? undefined : pick(r.key, e.shiftKey))}
      {...(lineup
        ? {
            draggable: true,
            onDragStart: (e: DragEvent) => {
              e.dataTransfer.setData('text/x-item', r.key);
              e.dataTransfer.effectAllowed = 'move';
            },
            onDragOver: (e: DragEvent<HTMLElement>) => {
              e.preventDefault();
              const box = e.currentTarget.getBoundingClientRect();
              setSpot({ key: r.key, side: e.clientY < box.top + box.height / 2 ? 'before' : 'after' });
            },
          }
        : {})}
    >
      <td className="c1">
        <Tick on={on.has(r.key)} label={`Pick ${r.key}`} onPick={() => pick(r.key, false)} />
      </td>
      {cols.map((c) => (
        <td key={c} className={c === 'title' ? 't' : `${MONO.has(c) ? 'k' : c === 'type' ? 'ty' : 'm'}${c === 'key' || c === 'ref' ? '' : ' dn'}`}>
          {cell(r, c, n, today)}
        </td>
      ))}
    </tr>
  );
  const words = count(v.n, asked ? 'request' : 'item');
  return (
    <>
      <aside className="side">
        <Views />
      </aside>
      <div className="oz-work wkb">
        <StartHere />
        <div className="fbar">
          <span className="mb" ref={menu}>
            <Drop label="Views" className="btn s" open={viewing} onOpen={(o) => (setViewing(o), o || viewChange.open(undefined))}>
              {(close) => (
                <div className="oz-views">
                  <Views close={close} />
                </div>
              )}
            </Drop>
          </span>
          <Filters />
          <span className="sp" />
          <span className="m">
            {p.work ? words : ''}
            {v.more ? `, and ${v.more.toLocaleString('en-US')} more` : ''}
          </span>
          <Drop label={by === 'none' ? 'Group' : `Group: ${GROUP_BY_WORD[by]}`} className="btn s g dn" right>
            {(close) =>
              GROUPS.map((g) => (
                <Line
                  key={g}
                  text={GROUP_BY_WORD[g]}
                  on={g === by}
                  onPick={() => {
                    go({ group: g === 'none' ? undefined : g });
                    close();
                  }}
                />
              ))
            }
          </Drop>
          <Drop label="Columns" className="btn s g dn" right>
            {() =>
              COLUMNS.filter((c) => c !== 'title').map((c) => {
                const has = cols.includes(c);
                return <Line key={c} text={COLUMN_WORD[c]} tick on={has} onPick={() => go({ cols: (has ? cols.filter((x) => x !== c) : [...cols, c]).join(',') })} />;
              })
            }
          </Drop>
        </div>
        <div className="tw" onDragLeave={(e) => (!e.currentTarget.contains(e.relatedTarget as Node | null) ? setSpot(null) : undefined)} onDrop={lineup ? drop : undefined}>
          {v.error ? <p className="oz-empty">{v.error}</p> : null}
          <table className={lineup ? 'drag' : ''}>
            <thead>
              <tr>
                <th>
                  <Tick on={every && !part} label="Pick all" onPick={() => (part ? undefined : picks.toggle(keys))} />
                </th>
                {cols.map((c) => {
                  const is = order.by === c && !(v.view === 'you' && !sort);
                  return (
                    <th key={c} className={is ? 'sorted' : ''} aria-sort={is ? (order.desc ? 'descending' : 'ascending') : 'none'}>
                      <button type="button" onClick={() => go({ sort: is && !order.desc ? `-${c}` : c })}>
                        {asked && c === 'created' ? 'Asked' : COLUMN_WORD[c]}
                        {is ? (order.desc ? ' ↓' : ' ↑') : ''}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {grouped(shown, by, n, p.work?.starts).map((g) => (
                <Fragment key={g.id}>
                  {g.name ? (
                    <tr className="gr">
                      <td colSpan={cols.length + 1}>
                        <Tick on={g.rows.every((r) => on.has(r.key))} label={`Pick ${g.name}`} onPick={() => picks.toggle(g.rows.map((r) => r.key))} />
                        <b>{g.name}</b> {tally(g.rows, asked)}
                      </td>
                    </tr>
                  ) : null}
                  {g.rows.map(row)}
                </Fragment>
              ))}
            </tbody>
          </table>
          {!p.work || early || (!v.rows.length && !v.settled) ? <p className="oz-empty">Reading the work…</p> : v.rows.length || v.error ? null : <p className="oz-empty">Nothing here now.</p>}
          {left > 0 ? (
            <button type="button" className="oz-more" disabled={all} onClick={() => setAll(true)}>
              {all ? 'Reading the other' : 'Show the other'} {left.toLocaleString('en-US')}
            </button>
          ) : null}
          {lineup && shown.length ? (
            <p className="oz-empty">
              <Icon name="grip" size={12} /> Drag a row to its place. Builders take the top of the lineup first.
            </p>
          ) : null}
        </div>
        <Dock />
      </div>
    </>
  );
}
