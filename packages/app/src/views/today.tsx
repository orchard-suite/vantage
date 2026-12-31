/**
 * Today (VAN-5057, VAN-5058): one line with the switcher among the
 * reader's dashboards, the date, and the counts that matter, each a link;
 * then the widgets the person keeps, each at its
 * size, placed by the hub. The day at its large size is the stage across
 * the top; the next ask leads the main column with the queue
 * under it; the chief of staff heads the instruments beside them, and on
 * a phone it follows the asks and the rest stack under the day. An instrument that would run the side past the
 * asks moves to a row under both columns, so neither column ends in a
 * void. Customize hides a widget or picks its size, and
 * the hub keeps it (`today.widgets`); each change saves at once, and Undo
 * puts back the one before it. A widget that does not apply to the person
 * yet is left off, and Customize offers it with how it fills (VAN-5066).
 * Customizing adds its controls to the date line and one line of help the
 * person may close for good, so the top of the page stays the day's
 * (VAN-5067).
 */
import { PageHeader } from '../kit/marks.tsx';
import { Alert } from '../kit/alert.tsx';
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { deskHref } from '../../../hub/src/web/desk-model.ts';
import { isTodayKind, WIDGETS, type TodayKind, type WidgetKind, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import type { TodayWidgets } from '../../../hub/src/prefs/today.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { Icon } from '../kit/icon.tsx';
import { DisplayPop } from '../kit/controls.tsx';
import { CustomizeContext, type Customize } from '../widgets/frame.tsx';
import { Widget } from '../widgets/registry.tsx';
import { HomeSwitch } from './home-tabs.tsx';
import { buildersHref } from '../../../hub/src/floor/words.ts';
import { IdleLine } from './free-line.tsx';
import { RunningSprints, sprintsRun } from './sprint-lines.tsx';
import { usePhone } from '../frame/page-bar.ts';
import { useTopSlot } from '../frame/top-slot.ts';

/** The least bar that holds the whole headline beside help, Search, and New, and the least that holds its switcher and date, in pixels. */
const BAR_LEAST = 1180;
const NAME_LEAST = 700;

/** Where the headline stands: all of it in the top bar, its name there and its counts on the page, or all of it on the page. */
type Place = { readonly bar: HTMLElement | null; readonly name: HTMLElement | null };

/** The line: the switcher, the date, then each count that matters as a link to what it counts. */
function Line({ m, shows, editing, flip, tools, at: { bar, name } }: { readonly m: ViewOf<'today'>; readonly shows: (k: WidgetKind) => boolean; readonly editing: boolean; readonly flip: () => void; readonly tools?: ReactNode; readonly at: Place }) {
  const at = new Date(m.at);
  const day = at.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const short = at.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const { asks, shipped, behind, stopped, risk } = m.counts;
  const run = m.sprints ? sprintsRun(m.sprints) : 0;
  const lead = <HomeSwitch tabs={m.tabs} at="today" />;
  const title = (
    <>
      <span className="td-dl">{day}</span>
      <span className="td-ds" aria-hidden="true">{short}</span>
    </>
  );
  const facts = (
    <span key="f" className="td-facts">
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
        <a className="warn" href={shows('agents') ? '#agents' : buildersHref()}>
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
      {run && !editing ? (
        <a href="#sprints">
          <b>{run}</b>
          {run === 1 ? 'sprint runs' : 'sprints run'}
        </a>
      ) : null}
    </span>
  );
  const actions = (
    <>
      {tools}
      <button type="button" className={`btn${editing ? ' primary' : ''}`} aria-pressed={editing} aria-label={editing ? 'Done' : 'Customize'} title={editing ? 'Done' : 'Customize'} onClick={flip}>
        <Icon name="sliders" size={13} />
        {editing ? <span>Done</span> : null}
      </button>
    </>
  );
  if (!bar && name)
    return (
      <>
        {createPortal(<PageHeader lead={lead} title={title} />, name)}
        <div className="td-line">
          {facts}
          {actions}
        </div>
      </>
    );
  const line = <PageHeader lead={lead} title={title} sub={[facts]} actions={actions} />;
  return bar ? createPortal(line, bar) : line;
}

/** Where a closed help line stays closed, on this browser. */
const HELP_SHUT = 'vantage.today.customize-help';

/**
 * While customizing, beside Done on the date line: the widgets that are
 * off (hidden, or not the person's yet with how each fills) in one menu,
 * then Undo and Reset. Nothing here takes a row of the page.
 */
function Tools({ hidden, notYet, show, early, reset, undo }: { readonly hidden: readonly TodayKind[]; readonly notYet: readonly TodayKind[]; readonly show: (k: TodayKind) => void; readonly early: (k: TodayKind) => void; readonly reset: () => void; readonly undo: (() => void) | undefined }) {
  const { shell } = useFrame();
  const off = hidden.length + notYet.length;
  return (
    <span className="td-eda">
      {off ? (
        <DisplayPop label={`More widgets ${off}`} icon="plus">
          <ul className="td-more" aria-label="Widgets that are off">
            {hidden.map((k) => (
              <li key={k}>
                <span>
                  <b>{WIDGETS[k].name}</b> You hid it.
                </span>
                <button type="button" className="btn sm" onClick={() => show(k)}>
                  Show
                </button>
              </li>
            ))}
            {notYet.map((k) => (
              <li key={k}>
                <span>
                  <b>{WIDGETS[k].name}</b> {shell.empty[k].start}
                </span>
                <button type="button" className="btn sm" onClick={() => early(k)}>
                  Show anyway
                </button>
              </li>
            ))}
          </ul>
        </DisplayPop>
      ) : null}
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
  );
}

/** One line of help while customizing, closed for good with its x. */
const Help = () => (
  <Alert icon="sliders" keep={HELP_SHUT}>
    Each widget has its own size and Hide. The hub places them.
  </Alert>
);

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
    const css = getComputedStyle(s);
    // On a phone the instruments stand in the page's one column, with no box of their own around them.
    if (css.display === 'contents' || s.offsetTop > m.offsetTop) return setKept(all);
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
  const bar = useTopSlot(BAR_LEAST);
  const name = useTopSlot(NAME_LEAST);
  const phone = usePhone();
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
  // What runs ends the side; on a phone it follows the asks.
  const sprints = view.sprints && !editing ? <RunningSprints s={view.sprints} /> : null;
  const lead = at('main').find((w) => w.kind === 'asks');
  const fit = useSideFit(side.length, view, editing);
  const foot = side.filter((_, i) => !fit.keeps(i));
  // The headline is the top bar's own as far as the bar has room for it, so the day starts right under the bar (VAN-5057 point 1).
  const line = <Line at={{ bar, name }} m={view} shows={shows} editing={editing} flip={() => setEditing((e) => !e)} tools={editing ? <Tools hidden={view.hidden} notYet={view.notYet} show={(k) => save({ ...kept(), hidden: view.hidden.filter((h) => h !== k) })} early={(k) => save({ ...kept(), shown: [...view.shown, k] })} reset={() => save({ hidden: [], sizes: {}, shown: [] })} undo={before ? () => save(before, true) : undefined} /> : undefined} />;
  return (
    <CustomizeContext.Provider value={editing ? customize : undefined}>
      <div className={`td-page${name ? ' barred' : ''}${editing ? ' editing' : ''}`}>
        {line}
        {editing ? <Help /> : null}
        {view.idle && !editing ? <IdleLine i={view.idle} /> : null}
        {at('top').map(draw)}
        <div className={`td-cols${side.length || (sprints && !phone) ? '' : ' alone'}`}>
          <div className="td-main" ref={fit.main}>
            {at('main').map((w) => (
              <Fragment key={w.kind}>
                {draw(w)}
                {phone && w === lead ? sprints : null}
              </Fragment>
            ))}
            {phone && !lead ? sprints : null}
          </div>
          {side.length || (sprints && !phone) ? (
            <div className="td-side" ref={fit.side}>
              {side.filter((_, i) => fit.keeps(i)).map(draw)}
              {phone ? null : sprints}
            </div>
          ) : null}
        </div>
        {foot.length ? <div className="td-foot">{foot.map(draw)}</div> : null}
      </div>
    </CustomizeContext.Provider>
  );
}
