/**
 * Where an epic fits in the plan, on its own page (VAN-3181). The route on
 * its card shows what comes before it and after it (strip.ts), and under
 * that what it waits on by name. The zoom over its parts (zoom.tsx) steps
 * out from there. All of them are about one epic, so the page holds what
 * they share once: how far out a person looks, and the epics read so far,
 * which the card over each square says more about (card.tsx).
 */
import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ItemModel } from '../../../../hub/src/web/item-model.ts';
import { EpicGraph, type EpicNode, type EpicRoute } from '../../../../hub/src/web/epic-graph.ts';
import { EpicCard } from './card.tsx';
import { Plan } from './plan.ts';
import { drawStrip } from './strip.ts';

/** How far out to look: this epic's own parts, its neighbors, its program, or every program. */
export type Step = 'parts' | 'near' | 'program' | 'all';

export interface Fit {
  readonly route: EpicRoute;
  readonly graph: EpicGraph;
  readonly step: Step;
  readonly go: (to: Step) => void;
  /** Every epic read so far, by key. */
  readonly known: Map<string, EpicNode>;
}

const Ctx = createContext<Fit | undefined>(undefined);
export const useFit = (): Fit | undefined => useContext(Ctx);

/** The page of an epic that has a place in the plan; any other page is drawn as it is. */
export function FitProvider({ m, children }: { readonly m: ItemModel; readonly children: ReactNode }) {
  return m.route ? <Provider route={m.route}>{children}</Provider> : children;
}

function Provider({ route, children }: { readonly route: EpicRoute; readonly children: ReactNode }) {
  const [step, go] = useState<Step>('parts');
  const known = useRef(new Map<string, EpicNode>()).current;
  const fit = useMemo<Fit>(() => {
    for (const n of route.nodes) known.set(n.key, n);
    return { route, graph: new EpicGraph(route), step, go, known };
  }, [route, step, known]);
  return (
    <Ctx value={fit}>
      {children}
      <EpicCard fit={fit} />
    </Ctx>
  );
}

/** How wide an element is, again each time that changes or its words get their font. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [at, setAt] = useState({ width: 0, fonts: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = (): void => setAt((was) => (was.width === el.clientWidth ? was : { ...was, width: el.clientWidth }));
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    let on = true;
    void document.fonts?.ready.then(() => on && setAt((was) => ({ ...was, fonts: was.fonts + 1 })));
    return () => {
      on = false;
    };
  }, []);
  return [ref, at] as const;
}

export const fontOf = (el: Element): string => getComputedStyle(el).fontFamily;
/** Scrolls on its own only for a person who did not ask for less motion. */
export const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How many of the waits outside it are named before the rest are counted. */
const NAMED = 3;

/** The route, and under it what has to ship elsewhere before the epic can finish. */
export function EpicRouteStrip() {
  const fit = useFit();
  const [road, at] = useWidth<HTMLDivElement>();
  const go = fit?.go;
  const route = fit?.route;
  useLayoutEffect(() => {
    const el = road.current;
    if (!el || !route || !go || !at.width) return;
    drawStrip(el, new Plan(route, route, fontOf(el)), () => {
      go('program');
      document.getElementById('parts')?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
    });
  }, [road, route, go, at]);
  if (!route) return null;
  const { must } = route;
  return (
    <>
      <div className="er" ref={road} role="group" aria-label="What comes before it and after it" />
      {must.length ? (
        <p className="er-must">
          Before it can finish:{' '}
          {must.slice(0, NAMED).map((x, i) => (
            <Fragment key={x.key}>
              {i ? ', ' : null}
              <a href={x.url} data-epic={x.key}>
                {x.parts ? `${x.parts} ${x.parts === 1 ? 'part' : 'parts'} of ` : null}
                {x.name}
              </a>
            </Fragment>
          ))}
          {must.length > NAMED ? `, and ${must.length - NAMED} more` : null}
        </p>
      ) : null}
    </>
  );
}
