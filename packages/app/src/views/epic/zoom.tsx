/**
 * How far out a person looks at the plan from an epic's page (VAN-3181).
 * Four steps stand over its parts, each named for the layer it shows: this
 * epic, its neighbors, its program by name, and every program. A step
 * takes the place of the list, so the page grows no longer, and the one
 * shown stays until the next has come. An epic keeps its square from step
 * to step: it moves to its new place rather than being drawn anew.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { EpicMap } from '../../../../hub/src/web/epic-graph.ts';
import { EASE } from '../../../../render/src/tokens.ts';
import { Alert } from '../../kit/alert.tsx';
import { get } from '../../lib/api.ts';
import { drawFar } from './far.ts';
import { drawGrid } from './grid.ts';
import { Plan } from './plan.ts';
import { fontOf, still, useFit, useWidth, type Fit, type Step } from './route.tsx';
import { drawRows } from './rows.ts';

type Out = Exclude<Step, 'parts'>;
const spanOf = (s: Out): 'program' | 'all' => (s === 'all' ? 'all' : 'program');
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Under this width the plan runs down the page. */
const PHONE = 520;
/** A move keeps a square in the eye, and is over before it is waited on. */
const MOVE = { duration: 380, easing: EASE } as const;
const FADE_MS = 260;
const LIST_FADE_MS = 220;

/** The layer each step shows, as the squares in it: this epic's own are lit. */
const GLYPHS: Readonly<Record<Step, readonly (readonly [x: number, y: number, size: number, mine?: true])[]>> = {
  parts: [[5.5, 5.5, 5, true]],
  near: [[1, 6, 3.6], [6.2, 6, 3.6, true], [11.4, 6, 3.6]],
  program: [1.6, 6.4, 11.2].flatMap((y) => [1.6, 6.4, 11.2].map((x) => (x === 6.4 && y === 6.4 ? ([x, y, 3.2, true] as const) : ([x, y, 3.2] as const)))),
  all: [1, 8.6].flatMap((y) => [1, 8.6].flatMap((x) => [0, 3.5].flatMap((a) => [0, 3.5].map((b) => (x + y + a + b === 2 ? ([x + a, y + b, 2.5, true] as const) : ([x + a, y + b, 2.5] as const)))))),
};

function Glyph({ of }: { readonly of: Step }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      {GLYPHS[of].map(([x, y, s, mine]) => (
        <rect key={`${x} ${y}`} x={x} y={y} width={s} height={s} rx={s * 0.28} className={mine ? 'mine' : undefined} />
      ))}
    </svg>
  );
}

/** The epics further out, read when a step first needs them and again when the epic's own way changed. */
function useAround(fit: Fit, step: Out | undefined, soon: Out | undefined): { readonly map: EpicMap | undefined; readonly failed: boolean; readonly again: () => void } {
  const want = step ?? soon;
  const span = want ? spanOf(want) : 'program';
  const { route } = fit;
  const stamp = useMemo(() => JSON.stringify([route.nodes.map((n) => [n.key, n.state, n.parts]), route.waits]), [route]);
  const q = useQuery({
    queryKey: ['epic-around', route.here, span, stamp],
    queryFn: ({ signal }) => get<EpicMap>(`/api/v1/items/${encodeURIComponent(route.here)}/around?span=${span}`, signal),
    enabled: !!want,
    staleTime: 60_000,
    // What is on the screen stays while newer epics come, never another step's.
    placeholderData: (had, was) => (was?.queryKey[1] === route.here && was.queryKey[2] === span ? had : undefined),
  });
  return { map: step ? q.data : undefined, failed: !!step && q.isError && !q.data, again: () => void q.refetch() };
}

interface Drawn {
  readonly over: boolean;
  readonly waits: boolean;
  readonly faded: boolean;
}

/** The heading of an epic's parts, the steps out from them, and the step a person is on; `list` is the parts themselves. */
export function EpicZoom({ heading, list }: { readonly heading: ReactNode; readonly list: ReactNode }) {
  const fit = useFit();
  return fit ? <Zoom fit={fit} heading={heading} list={list} /> : (
    <>
      {heading}
      {list}
    </>
  );
}

function Zoom({ fit, heading, list }: { readonly fit: Fit; readonly heading: ReactNode; readonly list: ReactNode }) {
  const { route, graph, step, go, known } = fit;
  const [soon, setSoon] = useState<Out>();
  const around = useAround(fit, step === 'parts' ? undefined : step, soon);
  // The step drawn: the one asked for, once its epics are here.
  const ready = step === 'parts' || !!around.map || around.failed;
  const [shown, setShown] = useState<Step>('parts');
  if (ready && shown !== step) setShown(step);
  const out = ready && step !== 'parts' ? step : undefined;
  const last = useRef<EpicMap>(undefined);
  if (around.map) last.current = around.map;
  const map = shown === 'parts' ? undefined : (around.map ?? last.current);

  const [sec, at] = useWidth<HTMLDivElement>();
  const box = useRef<HTMLDivElement>(null);
  const listed = useRef<HTMLDivElement>(null);
  const was = useRef<Step>('parts');
  const [drawn, setDrawn] = useState<Drawn>();
  const phone = at.width > 0 && at.width < PHONE;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const moved = was.current !== shown;
    was.current = shown;
    const from = new Map(moved && !still() ? [...el.querySelectorAll<HTMLElement>('[data-epic]')].map((a) => [a.dataset['epic']!, markOf(a).getBoundingClientRect()]) : []);
    if (shown === 'parts') {
      el.replaceChildren();
      if (moved && !still()) listed.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LIST_FADE_MS });
      return;
    }
    if (!map || !at.width || around.failed) return;
    for (const n of map.nodes) if (!known.has(n.key)) known.set(n.key, n);
    const plan = new Plan(map, route, fontOf(el));
    el.replaceChildren();
    if (shown === 'all') drawFar(el, plan, at.width, phone);
    else if (phone) drawRows(el, plan, shown === 'near');
    else drawGrid(el, plan, at.width, shown === 'near');
    setDrawn({
      over: !!el.querySelector('.e:not(.wait)'),
      waits: !!el.querySelector('.e.wait'),
      faded: shown === 'all' || !!el.querySelector('.em-c:not(.on,.run),i.off,li.side'),
    });
    if (moved && !still()) move(el, from);
  }, [map, shown, at, phone, route, known, around.failed]);
  // Someone who came by a link to one of the parts wants the parts.
  useEffect(() => {
    const named = (): void => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (!id || document.getElementById(id)) return;
      go('parts');
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    };
    window.addEventListener('hashchange', named);
    return () => window.removeEventListener('hashchange', named);
  }, [go]);

  const { program } = graph.here;
  const near = graph.afterOf(route.here).length + graph.beforeOf(route.here).length;
  const parts = graph.here.parts.length;
  const steps: readonly (readonly [Step, string, string])[] = [
    ['parts', 'This epic', plural(parts, 'part')],
    ['near', 'Neighbors', near ? plural(near, 'epic') : 'None'],
    ['program', 'Program', program],
    ['all', 'All programs', plural(route.programs, 'program')],
  ];
  const shipped = (ns: EpicMap['nodes']): number => ns.filter((n) => n.state === 'shipped').length;
  const home = map?.nodes.filter((n) => n.space === graph.here.space) ?? [];
  const head = {
    near: ['Neighbors', `${graph.afterOf(route.here).length} just before it, ${graph.beforeOf(route.here).length} just after`],
    program: [program, `Program, ${plural(home.length, 'epic')}, ${shipped(home)} shipped`],
    all: ['All programs', `${plural(map?.nodes.length ?? 0, 'epic')}, ${shipped(map?.nodes ?? [])} shipped`],
  } as const;
  return (
    <div ref={sec} className={phone ? 'em phone' : 'em'} aria-busy={!ready}>
      {shown === 'parts' || around.failed ? heading : (
        <h2 id="parts-h" className="ep-h">
          {head[shown][0]} <span>{head[shown][1]}</span>
        </h2>
      )}
      <div className="em-z" role="group" aria-label="How far out to look">
        {steps.map(([z, name, holds]) => {
          const soonZ = z === 'parts' ? undefined : z;
          return (
            <button key={z} type="button" aria-pressed={step === z} onClick={() => go(z)} onPointerEnter={() => setSoon(soonZ)} onFocus={() => setSoon(soonZ)}>
              <Glyph of={z} />
              <span>
                <b>{name}</b>
                <small>{holds}</small>
              </span>
            </button>
          );
        })}
      </div>
      <div ref={box} className="em-b" hidden={shown === 'parts' || around.failed} />
      {around.failed ? (
        <Alert
          tone="bad"
          live
          closable={false}
          act={
            <button type="button" className="btn sm" onClick={around.again}>
              Try again
            </button>
          }
        >
          The plan did not load.
        </Alert>
      ) : null}
      {shown === 'parts' ? <div ref={listed}>{list}</div> : out || map ? <Key drawn={drawn} all={shown === 'all'} alone={!near} map={route.map} /> : null}
    </div>
  );
}

/** What the marks mean: only the lines and the fading the picture has. */
function Key({ drawn, all, alone, map }: { readonly drawn: Drawn | undefined; readonly all: boolean; readonly alone: boolean; readonly map: string | undefined }) {
  const line = (look: string, words: string): ReactNode => (
    <span>
      <svg width="24" height="6" aria-hidden="true">
        <path d="M2 3H22" className={look} />
      </svg>
      {words}
    </span>
  );
  return (
    <>
      {alone && !all ? <p className="em-0">It waits on nothing, and nothing waits on it.</p> : null}
      <div className="em-k">
        <span>
          <i className="shipped" aria-hidden="true" />
          Shipped
        </span>
        <span>
          <i className="working" aria-hidden="true" />
          Under way
        </span>
        <span>
          <i className="later" aria-hidden="true" />
          To do
        </span>
        <span>{all ? 'One square is one epic. A bigger square is more work.' : 'One square is one part of the work.'}</span>
        {drawn?.over ? line('e', 'Wait is over') : null}
        {drawn?.waits ? line('e wait', 'Still waits') : null}
        {drawn?.faded ? <span>Faded: not linked to it</span> : null}
        {map ? (
          <a className="em-map" href={map}>
            Open the map
          </a>
        ) : null}
      </div>
    </>
  );
}

/** What of an epic moves from step to step: its ring or its square. */
const markOf = (a: HTMLElement): Element => a.querySelector('.em-ring,.em-sq') ?? a;

/** Each epic that was on the screen goes from where it stood to where it stands now. */
function move(box: HTMLElement, from: ReadonlyMap<string, DOMRect>): void {
  box.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: FADE_MS });
  for (const a of box.querySelectorAll<HTMLElement>('[data-epic]')) {
    const o = from.get(a.dataset['epic']!);
    const mark = markOf(a);
    const r = mark.getBoundingClientRect();
    if (!o || !r.width) continue;
    mark.animate([{ transform: `translate(${o.x - r.x}px,${o.y - r.y}px) scale(${o.width / r.width})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], MOVE);
  }
}
