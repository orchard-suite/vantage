/**
 * The Control room (VAN-5048): one page that says who has what, what it
 * costs, what fails, and what runs. Everything on it is about whoever the
 * address narrows it to, so a link opens the same view for the next admin,
 * and narrowing asks the hub for nothing.
 */
import { useMemo, useRef, useState } from 'react';
import { LISTS, NARROWS, paneHref, scopeOf, type Scope } from '../../../../hub/src/web/admin-pane/paths.ts';
import type { PaneModel } from '../../../../hub/src/web/admin-pane/shape.ts';
import { PageTitle } from '../../kit/marks.tsx';
import { navigate, useHere } from '../../lib/router.ts';
import { findIn, inList, LIST_IDS, nameOf, scoped, sentence, shownOf, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';
import { Grid, type Go } from './grid.tsx';
import { Changed, Fails, Money, Needs, Runs, Use } from './panels.tsx';
import { PopButton, under } from './pop.tsx';
import { SideSheet } from './sheet.tsx';

const NOTHING: Readonly<Record<(typeof NARROWS)[number], undefined>> = { list: undefined, team: undefined, person: undefined, tool: undefined, space: undefined };
const CHIP = { team: 'Team', person: 'Person', tool: 'Holds', space: 'Can open' } as const;
/** What changes only how the page is drawn takes the address's place, so Back leaves the page. */
const QUIET: ReadonlySet<string> = new Set<keyof Scope>(['across']);

/** Finds a person, a team, a tool, or a space by name, and narrows the page to it. */
function Finder({ m, go }: { readonly m: PaneModel; readonly go: Go }) {
  const [typed, setTyped] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const hits = findIn(m, typed);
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
    go({ [h.key]: h.id });
  };
  return (
    <>
      <input
        ref={box}
        className="field fi"
        placeholder="Find a person, team, tool, or space"
        aria-label="Find a person, team, tool, or space"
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

function ScopeLine({ x, go }: { readonly x: Shown; readonly go: Go }) {
  const { m, s } = x;
  const tool = nameOf(m, 'tool', s.tool);
  return (
    <div className="scope">
      <Finder m={m} go={go} />
      {NARROWS.map((k) =>
        s[k] === undefined ? null : (
          <button key={k} type="button" className="chip on" onClick={() => go({ [k]: undefined })}>
            {k === 'list' ? <b>{LISTS[s.list!]}</b> : <>{CHIP[k]}: <b>{nameOf(m, k, s[k]) ?? 'not found'}</b></>} <span aria-label="Take this off">×</span>
          </button>
        ),
      )}
      {s.list ? null : (
        <div className="lists">
          {LIST_IDS.map((l) => {
            const n = x.people.filter((p) => inList(p, l)).length;
            return n ? (
              <button key={l} type="button" className="chip" onClick={() => go({ list: l })}>
                {LISTS[l]} <b>{n}</b>
              </button>
            ) : null;
          })}
        </div>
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
    </div>
  );
}

export function ControlRoomView({ view: m }: { readonly view: PaneModel }) {
  const here = useHere();
  const s = useMemo(() => scopeOf(new URLSearchParams(here.split('?')[1] ?? '')), [here]);
  const x = useMemo(() => shownOf(m, s), [m, s]);
  const go: Go = (to) => navigate(paneHref({ ...s, ...to }), { replace: Object.keys(to).every((k) => QUIET.has(k)) });
  return (
    <div className="op">
      <div className="hd">
        <div className="say">
          <PageTitle>{sentence(x)}</PageTitle>
        </div>
        <div className="rt">
          <PopButton label={m.months.find((o) => o.key === m.month)?.label ?? m.monthName}>
            {m.months.map((o) => (
              <button key={o.key} type="button" aria-current={o.key === m.month || undefined} onClick={() => go({ month: o.key === m.months[0]!.key ? undefined : o.key })}>
                {o.label}
              </button>
            ))}
          </PopButton>
          <PopButton label="Set up">
            {m.setup.map((g) => (
              <div key={g.title} role="group" aria-label={g.title}>
                <div className="pg">{g.title}</div>
                {g.links.map((l) => (
                  <a key={l.href} href={l.href}>
                    {l.label}
                  </a>
                ))}
              </div>
            ))}
          </PopButton>
        </div>
      </div>
      <ScopeLine x={x} go={go} />
      {m.says.map((t) => (
        <p key={t} className="says">
          {t}
        </p>
      ))}
      <div className="pane">
        <section className="gridbox" aria-label="Who has what">
          <Grid x={x} go={go} />
        </section>
        <div className="bside">
          <div className="bpans">
            <Needs x={x} go={go} />
            <Money x={x} />
          </div>
        </div>
        <div className="brest">
          <div className="bpans">
            <Use x={x} go={go} />
            <Fails x={x} go={go} />
          </div>
        </div>
        <div className="base">
          <div className="bpans">
            <Runs x={x} go={go} />
            <Changed x={x} />
          </div>
        </div>
      </div>
      {s.sheet ? <SideSheet m={m} at={s.sheet} go={go} close={() => navigate(paneHref({ ...s, sheet: undefined }), { replace: true })} /> : null}
    </div>
  );
}
