/** The one line over the grid: find somebody or something, what the columns are, what the rows stand under, which columns show, and the lists an admin asks for most. */
import { Icon } from '../../kit/icon.tsx';
import { useRef, useState, type ReactNode } from 'react';
import { MenuItem, MenuSection, Popover } from '@orchard-suite/ui';
import { ACROSS, GROUPS, LISTS, NAMES, NARROWS, type Across, type GroupBy } from '../../../../hub/src/web/admin-pane/paths.ts';
import type { PaneModel } from '../../../../hub/src/web/admin-pane/shape.ts';
import { findIn, inList, listsOf, nameOf, scoped, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';
import { SPACE, TOOL } from '../../../../hub/src/web/admin-pane/rows.ts';
import { YES } from './cells.tsx';
import { readsChoices } from './reads-cells.tsx';
import type { Go } from './grid.tsx';
import { under } from './pop.tsx';

const NOTHING: Readonly<Record<(typeof NARROWS)[number], undefined>> = { list: undefined, dept: undefined, team: undefined, person: undefined, tool: undefined, space: undefined };
const CHIP = { dept: 'Department', team: 'Team', person: 'Person', tool: 'Holds', space: 'Can open' } as const;
const SAYS: Readonly<Record<Across, string>> = { tools: 'Tools', reads: 'Instructions', spaces: 'Spaces', days: 'Money by day' };

/** Finds a person, a department, a team, a tool, or a space by name, and narrows the page to it. */
function Finder({ m, go }: { readonly m: PaneModel; readonly go: Go }) {
  const [typed, setTyped] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const hits = findIn(m, typed);
  const says = `Find a person, ${m.departments.length ? 'department' : 'team'}, tool, or space`;
  const show = (words: string): void => {
    setTyped(words);
    const el = list.current;
    if (!el || !box.current) return;
    if (!words.trim()) return el.hidePopover();
    el.showPopover();
    under(box.current, el);
  };
  const pick = (h: (typeof hits)[number]): void => {
    show('');
    go(h.key === 'name' ? { sheet: `${NAMES}:${h.id}` } : { [h.key]: h.id });
  };
  return (
    <>
      <input
        ref={box}
        className="field fi"
        placeholder={says}
        aria-label={says}
        autoComplete="off"
        value={typed}
        onChange={(e) => show(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) pick(hits[0]);
          else if (e.key === 'ArrowDown') {
            e.preventDefault();
            list.current?.querySelector('button')?.focus();
          }
        }}
      />
      <div ref={list} popover="auto" className="op-pop" role="group" aria-label="What was found">
        {hits.map((h) => (
          <button key={`${h.key}:${h.id}`} type="button" onClick={() => pick(h)}>
            <span>{h.name}</span>
            <small>{h.what}</small>
          </button>
        ))}
        {typed.trim() && !hits.length ? <div className="pg">Nothing by that name.</div> : null}
      </div>
    </>
  );
}

function GroupMenu({ m, by, go }: { readonly m: PaneModel; readonly by: GroupBy | undefined; readonly go: Go }) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const ways = (Object.keys(GROUPS) as GroupBy[]).filter((k) => (k === 'department' ? m.departments : m.teams).length);
  const pick = (next: GroupBy | undefined): void => {
    setAt(null);
    go({ by: next });
  };
  return (
    <>
      <button type="button" className="bt" aria-haspopup="menu" aria-expanded={!!at} onClick={(e) => setAt(at ? null : e.currentTarget)}>
        Group: <b>{by ? GROUPS[by] : 'None'}</b>
      </button>
      {at ? (
        <Popover anchor={at} onClose={() => setAt(null)} menu label="What the rows stand under" width={190}>
          {[undefined, ...ways].map((k) => (
            <MenuItem key={k ?? 'none'} check="radio" active={by === k} onClick={() => pick(k)}>
              {k ? GROUPS[k] : 'None'}
            </MenuItem>
          ))}
        </Popover>
      ) : null}
    </>
  );
}

function ColumnsMenu({ all, hidden, onHide }: { readonly all: readonly { readonly id: string; readonly name: string }[]; readonly hidden: ReadonlySet<string>; readonly onHide: (ids: readonly string[]) => void }) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const shown = all.filter((c) => !hidden.has(c.id)).length;
  const others = [...hidden].filter((id) => !all.some((c) => c.id === id));
  const off = all.filter((c) => hidden.has(c.id)).map((c) => c.id);
  return (
    <>
      <button type="button" className="bt" aria-haspopup="menu" aria-expanded={!!at} onClick={(e) => setAt(at ? null : e.currentTarget)}>
        Columns <b>{shown === all.length ? shown : `${shown} of ${all.length}`}</b>
      </button>
      {at ? (
        <Popover anchor={at} onClose={() => setAt(null)} menu label="Which columns show" width={230}>
          <div className="op-cols">
            {off.length ? <MenuItem onClick={() => onHide(others)}>Show every column</MenuItem> : null}
            <MenuSection title="Show" />
            {all.map((c) => (
              <MenuItem key={c.id} check="checkbox" active={!hidden.has(c.id)} onClick={() => onHide([...others, ...(hidden.has(c.id) ? off.filter((id) => id !== c.id) : [...off, c.id])])}>
                <span className="ck">{hidden.has(c.id) ? null : YES}</span>
                {c.name}
              </MenuItem>
            ))}
          </div>
        </Popover>
      ) : null}
    </>
  );
}

export function Toolbar({ month, x, go, hidden, onHide }: { /** The month's menu, first of a phone's one line; a wide page has it on the title line. */ readonly month?: ReactNode; readonly x: Shown; readonly go: Go; readonly hidden: ReadonlySet<string>; readonly onHide: (ids: readonly string[]) => void }) {
  const { m, s } = x;
  const tool = nameOf(m, 'tool', s.tool);
  const across = s.across ?? 'tools';
  const all = across === 'tools' ? m.tools.filter((t) => !t.nobody).map((t) => ({ id: `${TOOL}${t.id}`, name: t.name })) : across === 'spaces' ? m.spaces.map((w) => ({ id: `${SPACE}${w.id}`, name: w.name })) : across === 'reads' && m.reads ? readsChoices(m.reads) : [];
  return (
    <div className="scope pline">
      {month}
      <span className="find-ic">
        <Icon name="search" size={16} />
        <Finder m={m} go={go} />
      </span>
      <div className="seg" role="group" aria-label="What the columns are">
        {ACROSS.filter((k) => k !== 'reads' || m.reads).map((k) => (
          <button key={k} type="button" aria-pressed={across === k} onClick={() => go({ across: k })}>
            {SAYS[k]}
          </button>
        ))}
      </div>
      <GroupMenu m={m} by={s.by} go={go} />
      {all.length ? <ColumnsMenu all={all} hidden={hidden} onHide={onHide} /> : null}
      {NARROWS.map((k) =>
        s[k] === undefined ? null : (
          <button key={k} type="button" className="chip on" onClick={() => go({ [k]: undefined })}>
            {k === 'list' ? <b>{LISTS[s.list!]}</b> : <>{CHIP[k]}: <b>{nameOf(m, k, s[k]) ?? 'not found'}</b></>} <span aria-label="Take this off">×</span>
          </button>
        ),
      )}
      {scoped(s) ? (
        <button type="button" className="lnk" onClick={() => go(NOTHING)}>
          Show everyone
        </button>
      ) : null}
      {tool ? (
        <button type="button" className="lnk" onClick={() => go({ sheet: `tool:${s.tool}` })}>
          Open {tool}
        </button>
      ) : null}
      {nameOf(m, 'person', s.person) ? (
        <button type="button" className="lnk" onClick={() => go({ sheet: `person:${s.person}` })}>
          Open them
        </button>
      ) : null}
      <div className="lists">
        {(s.list ? [] : listsOf(m, across)).map((l) => {
          const n = x.people.filter((p) => inList(m, p, l)).length;
          return n ? (
            <button key={l} type="button" className="chip" onClick={() => go({ list: l })}>
              {LISTS[l]} <b>{n}</b>
            </button>
          ) : null;
        })}
      </div>
    </div>
  );
}
