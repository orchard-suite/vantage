/**
 * Orchestrate (VAN-3126, VAN-3180, VAN-0032): one page that zooms, from
 * every program down to one item, for a person or a space. The header
 * names it, switches its three looks (Epics, Builders, Timeline), and
 * carries the loop's stops, each with what waits there. Under it: where
 * the zoom sits, what it draws (Mine, Ours, Everything), the goals, and
 * one sentence of where it stands. At the zoom of every program the Epics
 * look opens with a map of all the work. The board holds the zoom, with each
 * level above it as one line; the tray beside it holds the stop in view,
 * and the move sheet takes the tray's place. A person's own Orchestrate
 * that cannot hold anything yet says what it holds.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { EmptyState } from '../kit/empty-state.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { useFrame } from '../lib/frame.ts';
import { SheetContext, type SheetAsk } from './orchestrate-acts.tsx';
import { AllLine, LaneLine, SprintLine, ZoomAll, ZoomEpic, ZoomItem, ZoomProgram, ZoomSprint } from './orchestrate-board.tsx';
import { Key } from './orchestrate-lines.tsx';
import { BuildersDay, BuildersLook, TimelineLook } from './orchestrate-looks.tsx';
import { boardOf, hrefTo, loopCounts, sentenceOf, type Board } from './orchestrate-model.ts';
import { Sheet } from './orchestrate-sheet.tsx';
import { Terrain } from './orchestrate-terrain.tsx';
import { Tray } from './orchestrate-tray.tsx';

const LOOK_WORD = { epics: 'Epics', builders: 'Builders', timeline: 'Timeline' } as const;
const STOP_WORD = { takein: 'Take in', shape: 'Shape', lineup: 'Line up', plan: 'Plan', run: 'Run', prove: 'Prove', review: 'Review', shelf: 'Shelf' } as const;
const LOOP = ['takein', 'shape', 'lineup', 'plan', 'run', 'prove', 'review'] as const;

function Loop({ b, sheet }: { readonly b: Board; readonly sheet: boolean }) {
  const n = loopCounts(b);
  const stop = (k: keyof typeof STOP_WORD, cls = '') => (
    <a key={k} className={cls || undefined} href={hrefTo(b.m, { ...(b.m.at ? { at: b.m.at } : {}), stop: k })} title={n[k] ? `${n[k]} wait here` : undefined} {...(b.m.stop === k && !sheet ? { 'aria-current': 'page' as const } : {})}>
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

function Goals({ b }: { readonly b: Board }) {
  const g = b.m.goals;
  return (
    <span className="oz-goals">
      <span className="faint">Goals</span>
      {g.length ? (
        g.map((x) => (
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

export function MapView({ view: m }: { readonly view: ViewOf<'map'> }) {
  const z = m.zoom;
  const b = useMemo(() => boardOf(z), [z]);
  const [ask, open] = useState<SheetAsk | null>(null);
  // A new zoom, look, or stop puts the tray back.
  useEffect(() => open(null), [z.at, z.look, z.stop, z.mode]);
  const { facts } = useFrame().shell;
  // A person who leads no program and has no agent reads what their own Orchestrate holds and how it fills; Everything still draws (VAN-5066).
  const fresh = m.whose === 'person' && !facts.programs && !facts.agents && z.mode === 'mine';
  const Body = ZOOM_BODY[z.zoom];
  return (
    <SheetContext.Provider value={{ ask, open }}>
      <div className="oz">
        <PageHeader
          tile={{ form: 'icon', icon: 'road' }}
          title={m.title}
          help={m.about}
          mode={
            <nav className="oz-looks" aria-label="Looks">
              {(['epics', 'builders', 'timeline'] as const).map((l) => (
                <a key={l} href={hrefTo(z, { ...(z.at ? { at: z.at } : {}), look: l })} {...(z.look === l ? { 'aria-current': 'page' as const } : {})}>
                  {LOOK_WORD[l]}
                </a>
              ))}
            </nav>
          }
          actions={<Loop b={b} sheet={!!ask} />}
        />
        <div className="oz-sub">
          <span className="oz-crumb">
            {z.crumbs.map((c, i) =>
              i === z.crumbs.length - 1 ? (
                <b key={i}>{c.label}</b>
              ) : (
                <span key={i} className="oz-crumb">
                  {c.href ? <a href={c.href}>{c.label}</a> : c.label}
                  <span className="faint">›</span>
                </span>
              ),
            )}
          </span>
          <span className="oz-seg" role="group" aria-label="What Orchestrate draws">
            {m.modes.map((o) => (
              <a key={o.id} href={o.href} {...(o.on ? { 'aria-current': 'page' as const } : {})}>
                {o.text}
              </a>
            ))}
          </span>
          <span className="sp" />
          <Goals b={b} />
        </div>
        {fresh ? (
          <EmptyState spot="orchestrate" size="l" />
        ) : (
          <>
            <div className="oz-say">{sentenceOf(b)}</div>
            <div className="oz-cmd">
              <section className="oz-board" aria-label="The board">
                {z.look === 'epics' && z.terrain ? <Terrain b={b} t={z.terrain} /> : null}
                <Key />
                {z.look === 'epics' ? (
                  <Body b={b} />
                ) : (
                  <>
                    <Above b={b} />
                    {z.look === 'builders' ? (
                      <BuildersLook b={b} />
                    ) : (
                      <TimelineLook b={b} />
                    )}
                  </>
                )}
              </section>
              <aside className={`oz-tray${ask || new URL(location.href).searchParams.has('stop') ? ' first' : ''}`} aria-label={ask ? 'Move sheet' : STOP_WORD[z.stop]}>
                {ask ? <Sheet b={b} /> : <Tray b={b} />}
              </aside>
            </div>
            {z.look === 'builders' ? (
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
