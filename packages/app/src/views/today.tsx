/**
 * Today (VAN-5057, VAN-5058): one line with the date and the counts that
 * matter, each a link; then the widgets the person keeps, each at its
 * size, placed by the hub. The day at its large size is the stage across
 * the top; the next ask leads the main column with the queue and Ask
 * Sprout under it; the instruments sit beside them, and on a phone they
 * stack under the asks. An instrument that would run the side past the
 * asks moves to a row under both columns, so neither column ends in a
 * void. Customize hides a widget or picks its size, and
 * the hub keeps it (`today.widgets`); each change saves at once, and Undo
 * puts back the one before it. A widget that does not apply to the person
 * yet is left off, and Customize offers it with how it fills (VAN-5066).
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { deskHref } from '../../../hub/src/web/desk-model.ts';
import { isTodayKind, WIDGETS, type TodayKind, type WidgetKind, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import type { TodayWidgets } from '../../../hub/src/prefs/today.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { Icon } from '../kit/icon.tsx';
import { CustomizeContext, type Customize } from '../widgets/frame.tsx';
import { Widget } from '../widgets/registry.tsx';
import { HomeTabsBar } from './home-tabs.tsx';

/** The line: the date, then each count that matters as a link to what it counts. */
function Line({ m, shows, editing, flip }: { readonly m: ViewOf<'today'>; readonly shows: (k: WidgetKind) => boolean; readonly editing: boolean; readonly flip: () => void }) {
  const day = new Date(m.at).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const { asks, shipped, behind, stopped, risk } = m.counts;
  return (
    <header className="td-line">
      <h1 className="td-date">{day}</h1>
      <p className="td-facts">
        {asks ? (
          <a href={shows('asks') ? '#asks' : deskHref('needs')}>
            <b>{asks}</b>
            {asks === 1 ? 'waits on you' : 'wait on you'}
          </a>
        ) : (
          <span>Nothing waits on you</span>
        )}
        {shipped && shows('shipped') ? (
          <a href="#shipped">
            <b>{shipped}</b>shipped
          </a>
        ) : shipped ? (
          <span>
            <b>{shipped}</b>shipped
          </span>
        ) : null}
        {behind ? (
          <a className="warn" href={shows('goals') ? '#goals' : '/goals'}>
            <b>{behind}</b>
            {behind === 1 ? 'goal behind' : 'goals behind'}
          </a>
        ) : null}
        {stopped ? (
          <a className="warn" href={shows('agents') ? '#agents' : '/floor'}>
            <b>{stopped}</b>
            {stopped === 1 ? 'agent stopped' : 'agents stopped'}
          </a>
        ) : null}
        {risk ? (
          <a className="warn" href={shows('programs') ? '#programs' : '/orchestrate'}>
            <b>{risk}</b>
            {risk === 1 ? 'program needs a look' : 'programs need a look'}
          </a>
        ) : null}
      </p>
      <button type="button" className={`btn${editing ? ' primary' : ''}`} aria-pressed={editing} onClick={flip}>
        <Icon name="sliders" size={13} />
        {editing ? 'Done' : 'Customize'}
      </button>
    </header>
  );
}

/** While customizing: what the page keeps, Undo for the last change, Reset for all of them, the widgets hidden, each a press from showing again, and those that do not apply yet, each with how it fills. */
function Customizing({ hidden, notYet, show, early, reset, undo }: { readonly hidden: readonly TodayKind[]; readonly notYet: readonly TodayKind[]; readonly show: (k: TodayKind) => void; readonly early: (k: TodayKind) => void; readonly reset: () => void; readonly undo: (() => void) | undefined }) {
  const { shell } = useFrame();
  return (
    <div className="td-edit" role="region" aria-label="Customize Today">
      <p>
        <b>Customize Today.</b> Hide a widget, or pick how much it shows. The hub places each one.
      </p>
      {hidden.length ? (
        <span className="td-hid">
          {hidden.map((k) => (
            <button key={k} type="button" className="btn sm" onClick={() => show(k)}>
              <Icon name="plus" size={12} />
              {WIDGETS[k].name}
            </button>
          ))}
        </span>
      ) : null}
      {notYet.length ? (
        <ul className="td-yet" aria-label="Not yours yet">
          {notYet.map((k) => (
            <li key={k}>
              <span>
                <b>{WIDGETS[k].name}</b> {shell.empty[k].start}
              </span>
              <button type="button" className="btn sm" onClick={() => early(k)}>
                <Icon name="plus" size={12} />
                Show anyway
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <span className="td-eda">
        {undo ? (
          <button type="button" className="btn sm" onClick={undo}>
            <Icon name="undo" size={12} />
            Undo
          </button>
        ) : null}
        <button type="button" className="btn sm" onClick={reset}>
          Reset
        </button>
      </span>
    </div>
  );
}

/** How far the side may run past the asks before its last instrument moves under both columns. */
const SLACK = 48;

/**
 * Which of the side's instruments stay beside the asks. With all of them
 * drawn there, each is measured, and in rank order each one stays while
 * the side still ends near the asks; one that would run it past moves to
 * the row under both columns, and a smaller one after it may still stay.
 * It measures again when the page's data, the main column's size, or the
 * faces change, and keeps all of them where the side sits under the main
 * column. While the page is customized it holds still, so what the person
 * arranges is the page they will see.
 */
function useSideFit(count: number, again: unknown, held: boolean) {
  const main = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState<readonly boolean[] | undefined>();
  const [shape, setShape] = useState('');
  useLayoutEffect(() => {
    if (!held) setKept(undefined);
  }, [count, again, shape, held]);
  useLayoutEffect(() => {
    const m = main.current;
    if (!m) return;
    const read = (): void => setShape(`${m.offsetWidth}x${m.offsetHeight}`);
    const seen = new ResizeObserver(read);
    seen.observe(m);
    void document.fonts?.ready.then(() => setShape((s) => `${s}+`));
    return () => seen.disconnect();
  }, []);
  useLayoutEffect(() => {
    const m = main.current;
    const s = side.current;
    if (kept || held || !m || !s) return;
    const all = Array.from({ length: count }, () => true);
    if (s.offsetTop > m.offsetTop) return setKept(all);
    const css = getComputedStyle(s);
    const gap = parseFloat(css.rowGap) || 0;
    // Past 1500 pixels the side takes two columns, so it holds about twice the asks' height.
    const room = (m.offsetHeight + SLACK) * (parseInt(css.columnCount, 10) || 1);
    let used = 0;
    setKept(
      [...s.children].map((w, i) => {
        const h = (w as HTMLElement).offsetHeight + (i ? gap : 0);
        if (i && used + h > room) return false;
        used += h;
        return true;
      }),
    );
  });
  return { main, side, keeps: (i: number): boolean => !kept || kept[i] !== false };
}

export function TodayView({ view }: { readonly view: ViewOf<'today'> }) {
  const { refresh, say } = useActs();
  const [editing, setEditing] = useState(false);
  const [before, setBefore] = useState<TodayWidgets | undefined>();
  const at = (place: WidgetSlot['place']) => view.widgets.filter((w) => w.place === place);
  const shows = (k: WidgetKind) => view.widgets.some((w) => w.kind === k);
  const kept = (): TodayWidgets => ({ hidden: [...view.hidden], sizes: Object.fromEntries(view.widgets.flatMap((w) => (isTodayKind(w.kind) ? [[w.kind, w.size]] : []))), shown: [...view.shown] });
  const save = (next: TodayWidgets, undoing = false): void => {
    setBefore(undoing ? undefined : kept());
    send('PUT', '/api/v1/me/prefs', { 'today.widgets': next })
      .then(() => refresh())
      .catch((e: Error) => say(e.message || 'That did not save.'));
  };
  const customize: Customize = {
    size: (kind: WidgetKind, size: WidgetSize) => isTodayKind(kind) && save({ ...kept(), sizes: { ...kept().sizes, [kind]: size } }),
    hide: (kind: WidgetKind) => isTodayKind(kind) && save({ ...kept(), hidden: [...view.hidden, kind] }),
  };
  const draw = (w: WidgetSlot) => <Widget key={w.kind} slot={w} />;
  const side = at('side');
  const fit = useSideFit(side.length, view, editing);
  const foot = side.filter((_, i) => !fit.keeps(i));
  return (
    <CustomizeContext.Provider value={editing ? customize : undefined}>
      <div className={`td-page${editing ? ' editing' : ''}`}>
        <HomeTabsBar tabs={view.tabs} at="today" />
        <Line m={view} shows={shows} editing={editing} flip={() => setEditing((e) => !e)} />
        {editing ? <Customizing hidden={view.hidden} notYet={view.notYet} show={(k) => save({ ...kept(), hidden: view.hidden.filter((h) => h !== k) })} early={(k) => save({ ...kept(), shown: [...view.shown, k] })} reset={() => save({ hidden: [], sizes: {}, shown: [] })} undo={before ? () => save(before, true) : undefined} /> : null}
        {at('top').map(draw)}
        <div className={`td-cols${side.length ? '' : ' alone'}`}>
          <div className="td-main" ref={fit.main}>
            {at('main').map(draw)}
          </div>
          {side.length ? (
            <div className="td-side" ref={fit.side}>
              {side.filter((_, i) => fit.keeps(i)).map(draw)}
            </div>
          ) : null}
        </div>
        {foot.length ? <div className="td-foot">{foot.map(draw)}</div> : null}
      </div>
    </CustomizeContext.Provider>
  );
}
