/**
 * The one work list (VAN-5073), as Orchestrate's Work and a space's Work
 * draw it: the views at the left, one line of filters and a sentence over
 * the rows, the rows, an item open beside them, and the acts on what is
 * picked at the foot. What is in view lives in the address; how each view
 * is drawn is kept as the reader's own. Where the page gives it no more
 * room than a phone has, it draws as it does on a phone.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { ViewDisplay } from '../../../../hub/src/prefs/display.ts';
import { keptOf, sortText, type Shape } from '../../../../hub/src/web/worklist-model.ts';
import { typing } from '../../lib/keys.ts';
import { Peek, stepIn, usePeekKeys } from '../list/peek.tsx';
import { useOz } from '../orchestrate-kit.tsx';
import { picks, usePicks, useViewChange, viewChange } from '../orchestrate-visit.ts';
import { Bar } from './bar.tsx';
import { Display, GroupMenu } from './display.tsx';
import type { Field } from './fields.ts';
import { Filter } from './filter.tsx';
import { Grid } from './grid.tsx';
import { keep, useMine } from './keep.ts';
import { ListContext, Pop, useWorkList, type ListAt, type PopAt } from './kit.tsx';
import { listOf, queryWith, shapeAt } from './model.ts';
import { Views } from './rail.tsx';
import { Save } from './save.tsx';
import { AsideMenu, PlanList, SetMenu, Tray } from './tray.tsx';

/** The widths the list changes at: a phone's, one with no room for the facts, and one whose sentence takes a line of its own. */
const PHONE = 700;
const NARROW = 760;
const SAYS = 900;
/** What the views and an item open beside the list take, and the least the list keeps: the views step aside first, then the item lies over the list. */
const VIEWS = 248;
const PEEK = 440;
const LEAST = 480;

/** How wide a thing is drawn, as it changes; nothing until it is measured. */
function useWidth(at: RefObject<HTMLElement | null>): number | undefined {
  const [w, setW] = useState<number>();
  useLayoutEffect(() => {
    const el = at.current;
    if (!el) return;
    const read = (): void => setW(el.clientWidth || undefined);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, [at]);
  return w;
}

const FOLD = 'work.views.folded';
function readFold(): boolean {
  try {
    return localStorage.getItem(FOLD) === '1';
  } catch {
    return false;
  }
}

/** What each part of a shape is in the address. */
const asked = (c: Partial<Shape>, s: Shape): Readonly<Record<string, string | undefined>> => ({
  ...(c.group === undefined ? {} : { group: c.group }),
  ...(c.sort === undefined ? {} : { sort: sortText({ ...s, ...c }) }),
  ...(c.cols === undefined ? {} : { cols: c.cols.join(',') || 'none' }),
  ...(c.rows === undefined ? {} : { rows: c.rows }),
});
/** The parts of a change worth keeping: the lineup is a look the reader opens, never how a view comes. */
function keptParts(c: Partial<Shape>, s: Shape): ViewDisplay {
  const all = keptOf({ ...s, ...c });
  return { ...(c.group === undefined ? {} : { group: all.group! }), ...(c.sort === undefined || c.sort === 'lineup' ? {} : { order: all.order! }), ...(c.cols === undefined ? {} : { props: all.props! }), ...(c.rows === undefined ? {} : { density: all.density! }) };
}

/** `above` stands over the filters, and `foot` under the last row. */
export function WorkList({ above, foot }: { readonly above?: ReactNode; readonly foot?: ReactNode }) {
  const { p, v, n, go } = useOz();
  const mine = useMine(p.kept);
  const shape = useMemo(() => shapeAt(p, mine), [p, mine]);
  const model = useMemo(() => listOf(p, v, n, shape), [p, v, n, shape]);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const width = useWidth(root) ?? Infinity;
  const room = useWidth(list) ?? Infinity;
  const phone = width <= PHONE;
  const [fold, setFold] = useState(readFold);
  const [pop, setPop] = useState<PopAt>();
  const [peek, setPeek] = useState<string>();
  const over = peek !== undefined && !phone && width - PEEK < LEAST;
  const folded = fold || (peek !== undefined && !over && width - PEEK - VIEWS < LEAST);
  const [picking, setPicking] = useState(false);
  const on = usePicks();
  const shut = useCallback(() => {
    setPop(undefined);
    viewChange.open(undefined);
  }, []);

  const at: ListAt = {
    shape,
    model,
    draw: (c) => {
      go(c ? asked(c, shape) : { group: undefined, sort: undefined, cols: undefined, rows: undefined }, true);
      const part = c && keptParts(c, shape);
      if (!part || Object.keys(part).length) void keep(p.kept, v.view, part, mine[v.view]);
    },
    open: (view) => {
      go({ view, query: undefined, group: undefined, sort: undefined, cols: undefined, rows: undefined, all: undefined });
      scroll.current?.scrollTo(0, 0);
      shut();
    },
    narrow: (added, replace) => go({ view: v.view, query: queryWith(p, v.view, added), all: undefined }, replace),
    phone,
    folded,
    fold: (next) => {
      setFold(next);
      shut();
      try {
        if (next) localStorage.setItem(FOLD, '1');
        else localStorage.removeItem(FOLD);
      } catch {
        // A browser that keeps nothing folds it for this visit.
      }
    },
    pop,
    menu: (id, from, field) => setPop((was) => (was?.id === id && was.from === from ? undefined : { id, from, field })),
    shut,
  };

  // The filter opens on a slash, before the palette takes it.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const slash = (e: KeyboardEvent): void => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      const from = bar.current?.querySelector<HTMLElement>('[data-filter]');
      if (!from?.offsetParent) return;
      e.preventDefault();
      e.stopPropagation();
      setPop({ id: 'filter', from });
    };
    addEventListener('keydown', slash, true);
    return () => removeEventListener('keydown', slash, true);
  }, []);

  usePeekKeys(root, peek, setPeek);
  useEffect(() => {
    if (peek || !on.size) return;
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !typing(e.target) && !document.querySelector('dialog[open]')) picks.clear();
    };
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [peek, on.size > 0]);

  // A plan's Change the view opens the form that changes it.
  const change = useViewChange();
  useEffect(() => {
    const from = change ? (root.current?.querySelector<HTMLElement>('[data-save]') ?? bar.current?.querySelector<HTMLElement>('button')) : undefined;
    if (from) setPop({ id: 'save', from });
  }, [change]);
  const open = (href: string): void => setPeek((was) => (was === href ? undefined : href));
  const cls = ['wl', ...(phone ? ['ph'] : room <= SAYS ? ['says'] : []), ...(folded ? ['fold'] : []), ...(peek ? [over ? 'over' : 'open'] : [])].join(' ');
  return (
    <ListContext.Provider value={at}>
      <div className={cls} ref={root}>
        {folded || phone ? null : (
          <nav className="wl-views" aria-label="Views of the work">
            <Views />
          </nav>
        )}
        <section className="wl-list" ref={list} aria-label="Work">
          {above}
          <div ref={bar} className="wl-top">
            <Bar picking={picking} pick={(next) => (setPicking(next), next || picks.clear())} />
          </div>
          <div className="wl-scroll" ref={scroll}>
            <Grid peek={peek} open={open} picking={picking} narrow={room <= NARROW} tight={room <= SAYS} />
            {foot}
          </div>
          <Tray />
          {pop ? <Menu at={pop} within={list} changes={change} /> : null}
        </section>
        {peek ? <Peek className="wl-peek" href={peek} step={(dir) => stepIn(root.current, peek, dir, setPeek)} close={() => setPeek(undefined)} /> : null}
      </div>
    </ListContext.Provider>
  );
}

/** The menu in hand. */
function Menu({ at, within, changes }: { readonly at: PopAt; readonly within: RefObject<HTMLElement | null>; readonly changes: string | undefined }) {
  const { p } = useOz();
  const { phone } = useWorkList();
  const start: Field = at.field ?? 'type';
  switch (at.id) {
    case 'views':
      return (
        <Pop key="views" within={within} label="Views" className="wl-menu wl-views">
          <Views />
        </Pop>
      );
    case 'filter':
      return (
        <Pop key="filter" within={within} label="Filter" className="wl-filter">
          <Filter start={start} />
        </Pop>
      );
    case 'group':
      return (
        <Pop key="group" within={within} label="Group by" className="wl-menu">
          <GroupMenu />
        </Pop>
      );
    case 'display':
      return (
        <Pop key="display" within={within} label="Display" className={phone ? 'wl-menu' : 'wl-disp'}>
          <Display />
        </Pop>
      );
    case 'save': {
      const of = p.saved.find((s) => s.slug === changes);
      return (
        <Pop key="save" within={within} label={of ? 'Change this view' : 'Save this view'} className="wl-menu">
          <Save key={of?.slug ?? ''} of={of} />
        </Pop>
      );
    }
    case 'set':
      return (
        <Pop key="set" within={within} label="Set on what is picked" className="wl-menu">
          <SetMenu />
        </Pop>
      );
    case 'plan':
      return (
        <Pop key="plan" within={within} label="Add to a plan" className="wl-menu">
          <PlanList />
        </Pop>
      );
    case 'aside':
      return (
        <Pop key="aside" within={within} label="Set aside" className="wl-menu">
          <AsideMenu />
        </Pop>
      );
  }
}
