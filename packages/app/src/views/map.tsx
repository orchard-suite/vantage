/**
 * Orchestrate (VAN-3126, VAN-3180, VAN-0032, VAN-5044 point 4): one page
 * that zooms, from every program down to one item, for a person or a
 * space, with four looks: the map and its epics, the builders, the
 * timeline, and every open item as a list. The map and the List slice the
 * same rows by the same controls, so a pick, a hidden tile, a zoom, and a
 * filter carry between them. The head draws at once; the board, which the
 * lines under the map need, follows. Beside them one panel holds what the
 * picks would do, the lineup, or the stop of the loop in view, and the
 * move sheet takes its place. A person who leads no program and has no
 * agent reads their own work alone.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { OrchestrateHead, OrchestratePage } from '../../../hub/src/web/orchestrate-zoom.ts';
import { EmptyState } from '../kit/empty-state.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { useFrame } from '../lib/frame.ts';
import { useHere } from '../lib/router.ts';
import { SheetContext, type SheetAsk } from './orchestrate-acts.tsx';
import { AllLine, LaneLine, SprintLine, ZoomAll, ZoomEpic, ZoomItem, ZoomProgram, ZoomSprint } from './orchestrate-board.tsx';
import { useKeep, WorkControls } from './orchestrate-controls.tsx';
import { tileOf } from '../../../hub/src/web/orchestrate-work-model.ts';
import { fieldOf, groupIn, inPlace, isPart, pickOf, regionsOf, rowsIn, sumsIn, type Cell, type Place, type Tile } from './orchestrate-field.ts';
import { headAt, useBoard, usePlaceWork } from './orchestrate-head.ts';
import { Key } from './orchestrate-lines.tsx';
import { PLACE, WorkList } from './orchestrate-list.tsx';
import { BuildersDay, BuildersLook, TimelineLook } from './orchestrate-looks.tsx';
import { WorkMap } from './orchestrate-map.tsx';
import { boardOf, headline, hrefTo, loopCounts, sentenceOf, type Board } from './orchestrate-model.ts';
import { LineupPanel, PicksPanel } from './orchestrate-panel.tsx';
import { Sheet } from './orchestrate-sheet.tsx';
import { Tray } from './orchestrate-tray.tsx';
import { useVisit, visit, type Visit } from './orchestrate-visit.ts';

const LOOK_WORD = { epics: 'Epics', builders: 'Builders', timeline: 'Timeline', list: 'List' } as const;
const STOP_WORD = { takein: 'Take in', shape: 'Shape', lineup: 'Line up', plan: 'Plan', run: 'Run', prove: 'Prove', review: 'Review', shelf: 'Shelf' } as const;
const LOOP = ['takein', 'shape', 'lineup', 'plan', 'run', 'prove', 'review'] as const;

function Loop({ m, on }: { readonly m: OrchestrateHead; /** The stop whose tray is in view. */ readonly on: boolean }) {
  const n = loopCounts(m);
  const stop = (k: keyof typeof STOP_WORD, cls = '') => (
    <a key={k} className={cls || undefined} href={hrefTo(m, { ...(m.at ? { at: m.at } : {}), stop: k })} title={n[k] ? `${n[k]} wait here` : undefined} {...(m.stop === k && on ? { 'aria-current': 'page' as const } : {})}>
      {STOP_WORD[k]}
      {n[k] ? <b>{n[k]}</b> : null}
    </a>
  );
  return (
    <nav className="oz-loop" aria-label="The loop">
      {LOOP.map((k) => stop(k, k === 'plan' ? 'cross' : ''))}
      <span className="div" />
      {stop('shelf', 'shelf')}
    </nav>
  );
}

function Goals({ goals }: { readonly goals: OrchestrateHead['goals'] }) {
  return (
    <span className="oz-goals">
      <span className="faint">Goals</span>
      {goals.length ? (
        goals.map((x) => (
          <a key={x.key} className="gc" href={x.href}>
            {x.title}
          </a>
        ))
      ) : (
        <>
          <span className="gc none">None set for {new Date().getFullYear()}</span>
          <a className="more" href="/goals">
            Set goals
          </a>
        </>
      )}
    </span>
  );
}

function Crumbs({ crumbs }: { readonly crumbs: OrchestrateHead['crumbs'] }) {
  return (
    <span className="oz-crumb">
      {crumbs.map((c, i) =>
        i === crumbs.length - 1 ? (
          <b key={i}>{c.label}</b>
        ) : (
          <span key={i} className="oz-crumb">
            {c.href ? <a href={c.href}>{c.label}</a> : c.label}
            <span className="faint">›</span>
          </span>
        ),
      )}
    </span>
  );
}

/** The levels above the zoom, each as one line, for the Builders and Timeline looks. */
function Above({ b }: { readonly b: Board }) {
  const m = b.m;
  const s = m.sprint ? m.sprints.find((x) => x.key === m.sprint) : undefined;
  return (
    <>
      <AllLine b={b} />
      {m.zoom !== 'all' && m.lane ? <LaneLine b={b} id={m.lane} up /> : null}
      {m.zoom === 'sprint' && s ? <SprintLine b={b} s={s} up /> : null}
    </>
  );
}

const ZOOM_BODY = { all: ZoomAll, program: ZoomProgram, epic: ZoomEpic, sprint: ZoomSprint, item: ZoomItem } as const;

/** What the schedule says of the zoom: its epics or items by group, the builders, or the timeline. */
function BoardOf({ m, b, error }: { readonly m: OrchestratePage; readonly b: Board | undefined; readonly error: string | undefined }) {
  if (!b) return <p className="om-wait">{error ? `The lines under the map could not be read. ${error}` : 'Reading who works on what…'}</p>;
  const Body = ZOOM_BODY[m.zoom];
  return (
    <section className="oz-board" aria-label="The board">
      <Key />
      {m.look === 'epics' ? (
        <Body b={b} />
      ) : (
        <>
          {m.work.yours ? null : <Above b={b} />}
          {m.look === 'builders' ? <BuildersLook b={b} /> : <TimelineLook b={b} />}
        </>
      )}
    </section>
  );
}

/** The stop's tray gives way to picks made after it opened, and comes back with the next stop asked for. */
function usePicksWin(m: OrchestratePage, picks: ReadonlySet<string>): boolean {
  const opened = useRef({ stop: '', picks });
  const stop = m.stopped ? `${m.stop} ${m.at ?? ''} ${m.look}` : '';
  if (opened.current.stop !== stop) opened.current = { stop, picks };
  return picks.size > 0 && (!m.stopped || picks !== opened.current.picks);
}

/** The places whose rows the visit wants: each opened in the List, and each a picked tile waits on. */
function wantedPlaces(v: Visit): string[] {
  return [...new Set([...Object.keys(v.full).flatMap((k) => (k.startsWith(PLACE) ? [k.slice(PLACE.length)] : [])), ...Object.values(v.wants).flat()])].sort();
}

export function MapView({ view }: { readonly view: ViewOf<'map'> }) {
  const v = useVisit();
  const wanted = useMemo(() => wantedPlaces(v), [v]);
  const places = usePlaceWork(view.zoom, wanted);
  const f = useMemo(() => fieldOf(view.zoom, places.loaded), [view.zoom, places.loaded]);
  const here = useHere();
  const m = useMemo(() => headAt(view.zoom, f, here), [view.zoom, f, here]);
  const { prefs } = useFrame().shell;
  // A tile picked before its rows came is picked once they do.
  useEffect(() => {
    const came = Object.entries(v.wants).filter(([, lanes]) => lanes.every((l) => places.loaded.has(l)));
    if (came.length) visit.took(Object.fromEntries(came.map(([tile]) => [tile, f.rows.filter((r) => !r.off && tileOf(r) === tile).map((r) => r.key)])));
  }, [v.wants, places.loaded, f]);
  const keep = useKeep();
  const [ask, open] = useState<SheetAsk | null>(null);
  // A new zoom, look, or stop puts the panel back.
  useEffect(() => open(null), [m.at, m.look, m.stop, m.mode]);

  const yours = m.work.yours === true;
  const place: Place = useMemo(() => ({ zoom: m.zoom, ...(m.at ? { at: m.at } : {}), ...(m.lane ? { lane: m.lane } : {}) }), [m.zoom, m.at, m.lane]);
  const deep = m.zoom === 'sprint' || m.zoom === 'item';
  const look = m.look === 'list' ? 'list' : m.look === 'epics' && !deep ? 'map' : undefined;
  const { board, error } = useBoard(m, look !== 'list', m.zoom === 'all' ? undefined : m.at);
  const b = useMemo(() => (board ? boardOf({ ...m, ...board }) : undefined), [m, board]);
  // A sheet on a card, an epic, or a sprint the board drew only as an outline reads the board of its place.
  const asked = useBoard(m, !!ask && !!board, ask?.key, board).board;
  const sb = useMemo(() => (asked ? (asked === board ? b : boardOf({ ...m, ...asked })) : undefined), [m, asked, board, b]);

  const by = groupIn(place, look === 'list' ? (v.group.list ?? prefs['orchestrate.list']) : (v.group.map ?? prefs['orchestrate.map']));
  const rows = useMemo(() => (look ? rowsIn(f, place, v, look) : []), [f, place, v, look]);
  const regions = useMemo(() => (look === 'map' ? regionsOf(f, place, rows, by, sumsIn(f, place, v.hidden)) : []), [f, place, rows, by, look, v.hidden]);
  const zoomTo = (at: string): string => hrefTo(m, { at });
  const laneOf = (c: Tile): string | undefined => c.rows[0]?.lane ?? c.counted?.[0];
  const tileHref = (c: Cell): string => {
    if (isPart(c)) return c.row.off ? c.row.href : zoomTo(c.key);
    const lane = laneOf(c);
    return !c.loose ? zoomTo(c.key) : lane && m.at !== lane ? zoomTo(lane) : hrefTo(m, { ...(m.at ? { at: m.at } : {}), look: 'list' });
  };

  const picksWin = usePicksWin(m, v.picks);
  const picked = !!look && picksWin && pickOf(f, v.picks).rows.length > 0;
  const tray = !yours && (m.stopped || !look);
  const none = m.zoom === 'all' && !m.work.filter && !m.work.rows.length && !m.work.sums?.length;
  const inView = useMemo(() => m.work.rows.filter(inPlace(place)), [m.work.rows, place]);
  const say = deep && b ? sentenceOf(b) : headline(m, inView);

  const side = ask && sb ? <Sheet b={sb} /> : picked ? <PicksPanel m={m} f={f} picks={v.picks} /> : tray ? b ? <Tray b={b} /> : null : yours ? null : <LineupPanel m={m} f={f} />;
  const sheet = ask && sb;
  return (
    <SheetContext.Provider value={{ ask, open }}>
      <div className={`oz${yours ? ' few' : ''}`}>
        <PageHeader
          tile={{ form: 'icon', icon: 'road' }}
          title={view.title}
          help={view.about}
          mode={
            <nav className="oz-looks" aria-label="Looks">
              {m.looks.map((l) => (
                <a key={l} href={hrefTo(m, { ...(m.at ? { at: m.at } : {}), look: l })} onClick={() => keep('orchestrate.look', l)} {...(m.look === l ? { 'aria-current': 'page' as const } : {})}>
                  {LOOK_WORD[l]}
                </a>
              ))}
            </nav>
          }
          actions={yours ? undefined : <Loop m={m} on={tray && !sheet && !picked} />}
        />
        <div className="oz-sub">
          <Crumbs crumbs={m.crumbs} />
          {yours ? null : (
            <>
              <span className="oz-seg" role="group" aria-label="What Orchestrate draws">
                {view.modes.map((o) => (
                  <a key={o.id} href={hrefTo({ ...m, mode: o.id }, { ...(m.at ? { at: m.at } : {}) })} {...(o.on ? { 'aria-current': 'page' as const } : {})}>
                    {o.text}
                  </a>
                ))}
              </span>
              <span className="sp" />
              {m.zoom === 'all' ? <Goals goals={m.goals} /> : null}
            </>
          )}
        </div>
        {none && yours ? (
          <EmptyState spot="mine" size="l" />
        ) : none && !m.sprints.length && m.lanes.every((l) => !l.shipped) ? (
          <EmptyState spot="orchestrate" size="l" />
        ) : (
          <>
            <div className="oz-say">{say}</div>
            <div className="oz-cmd">
              <div className="om-main">
                {look ? <WorkControls m={m} f={f} p={place} look={look} by={by} v={v} /> : null}
                {look === 'map' ? <WorkMap f={f} regions={regions} by={by} lens={m.lens} deep={m.zoom === 'epic'} picks={v.picks} zoomTo={zoomTo} tileHref={tileHref} /> : null}
                {look === 'list' ? <WorkList f={f} p={place} rows={rows} by={by} lens={m.lens} v={v} yours={yours} zoomTo={zoomTo} loading={places.loading} /> : <BoardOf m={m} b={b} error={error} />}
              </div>
              {side ? (
                <aside className={sheet || (tray && !picked) ? `oz-tray${sheet || m.stopped ? ' first' : ''}` : `om-tray${picked ? '' : ' idle'}`} aria-label={sheet ? 'Move sheet' : picked ? 'What starting them would do' : tray ? STOP_WORD[m.stop] : 'Lineup'}>
                  {side}
                </aside>
              ) : null}
            </div>
            {m.look === 'builders' ? (
              <section className="oz-day" aria-label="The day of runs">
                <BuildersDay />
              </section>
            ) : null}
          </>
        )}
      </div>
    </SheetContext.Provider>
  );
}
