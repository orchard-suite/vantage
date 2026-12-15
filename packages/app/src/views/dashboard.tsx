/**
 * A dashboard (VAN-5058 as VAN-5059 points 5, 11, and 12 amend it): a
 * person's own is a tab beside Today, and a space's is a tab on the
 * space's page, its Overview first. Its widgets sit in order across
 * a grid of four columns, each as wide as its size spans and as tall as its
 * content, packed tight (`board-pack.ts`); a narrower page has fewer
 * columns and caps the span. Its owner customizes it in place, with the
 * controls Today's widgets wear in their headers (`CellEditContext`): add
 * a widget, size it by its sizes or by dragging its corner, move it by
 * dragging or by its arrows, remove it, rename the dashboard, or delete it, and each change
 * saves at once. The Overview keeps its name; while the hub lays it out
 * there is nothing to remove, and once its owner changed it they may give
 * it the hub's layout back. A member of a space reads the space's
 * dashboards, keeps one off their home, or copies it to make it their own.
 */
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type PointerEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DashboardBoard } from '../../../hub/src/web/dashboard-model.ts';
import { isUnread, type WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { WIDGETS, spanOf, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { Widget } from '../widgets/registry.tsx';
import { CellEditContext } from '../widgets/frame.tsx';
import { SpaceHere } from '../widgets/space.tsx';
import { Gallery, type Pick } from '../widgets/gallery.tsx';
import { HomeTabsBar, hideTabs } from './home-tabs.tsx';
import { columnsOf, usePacking } from './board-pack.ts';

const same = (a: Pick, b: Pick): boolean => a.kind === b.kind && (a.ref ?? '') === (b.ref ?? '');
/** What a widget that points at one thing names it by: an item's key, else the name of what it read; its id when it could not be read. */
function thing(w: WidgetSlot): string | undefined {
  if (!w.ref || 'failed' in w) return w.ref;
  if (w.kind === 'program') return isUnread(w.data) ? w.ref : w.data.name;
  if (w.kind === 'orrery' || w.kind === 'action') return isUnread(w.data) ? w.ref : w.data.title;
  if (w.kind === 'item') return w.ref;
  return !w.data || isUnread(w.data) || !('space' in w.data) ? w.ref : w.data.space.name;
}
const label = (w: WidgetSlot): string => [WIDGETS[w.kind].name, thing(w)].filter(Boolean).join(' ');
const kept = (ws: readonly WidgetSlot[]) => ws.map((w) => ({ kind: w.kind, size: w.size, ...(w.ref ? { ref: w.ref } : {}) }));

/** The size of a kind whose span is nearest `span` columns, on a board of `cols`. */
function nearest(kind: WidgetSlot['kind'], span: number, cols: number): WidgetSize {
  const sizes = WIDGETS[kind].sizes;
  return sizes.reduce((best, s) => (Math.abs(Math.min(spanOf(kind, s), cols) - span) < Math.abs(Math.min(spanOf(kind, best), cols) - span) ? s : best), sizes[0]!);
}

/** A widget's corner while its dashboard is customized: dragged sideways, it sizes the widget, snapping to the columns its sizes span. */
function Corner({ w, size }: { readonly w: WidgetSlot; readonly size: (s: WidgetSize) => void }) {
  const from = useRef<{ readonly x: number; readonly width: number } | undefined>(undefined);
  const grab = (e: PointerEvent<HTMLSpanElement>): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { x: e.clientX, width: e.currentTarget.closest('.db-cell')!.getBoundingClientRect().width };
  };
  const drop = (e: PointerEvent<HTMLSpanElement>): void => {
    const start = from.current;
    const grid = e.currentTarget.closest<HTMLElement>('.db-grid');
    from.current = undefined;
    if (!start || !grid) return;
    const c = columnsOf(grid);
    const span = Math.max(1, Math.min(c.n, Math.round((start.width + e.clientX - start.x + c.gap) / (c.width + c.gap))));
    const to = nearest(w.kind, span, c.n);
    if (to !== w.size) size(to);
  };
  return WIDGETS[w.kind].sizes.length > 1 ? <span className="db-corner" title="Drag to size" aria-hidden="true" onPointerDown={grab} onPointerUp={drop} onPointerCancel={() => (from.current = undefined)} /> : null;
}

/** A person's own dashboard, beside Today. */
export function DashboardPage({ view }: { readonly view: ViewOf<'dashboard'> }) {
  return <DashboardView board={view.board} bar={<HomeTabsBar tabs={view.tabs} at={view.board.ref} />} gone="/" />;
}

/**
 * One dashboard under its tab row (`bar`). `gone` is where the page goes
 * once it is deleted; `hidden`, on a space's page, is what the reader
 * keeps off their home.
 */
export function DashboardView({ board: b, bar, gone, hidden }: { readonly board: DashboardBoard; readonly bar: ReactNode; readonly gone: string; readonly hidden?: readonly string[] }) {
  const { refresh, say } = useActs();
  const overview = b.overview === true;
  const inSpace = hidden !== undefined;
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [slots, setSlots] = useState(b.widgets);
  const version = useRef(b.version);
  const dragged = useRef<number | undefined>(undefined);
  const grid = useRef<HTMLDivElement>(null);
  usePacking(grid, `${editing ? 'e' : 'v'}:${slots.map((w) => `${w.kind}${w.ref ?? ''}${w.size}`).join(',')}`);
  const api = `/api/v1/dashboards/${encodeURIComponent(b.workspace)}/${encodeURIComponent(b.slug)}`;
  useEffect(() => {
    setSlots(b.widgets);
    version.current = b.version;
  }, [b]);
  /** Saves the dashboard as it now stands; a change that needs data the page does not hold reads the page again. */
  const save = (next: readonly WidgetSlot[], o: { readonly name?: string; readonly reread?: boolean } = {}): void => {
    setSlots(next);
    send<{ version?: string }>('PUT', api, { name: o.name ?? b.name, widgets: kept(next), version: version.current })
      .then((r) => {
        if (r.version) version.current = r.version;
        if (o.reread || o.name) return refresh();
      })
      .catch((e: Error) => {
        say(e.message || 'That did not save.');
        void refresh();
      });
  };
  const move = (from: number, to: number): void => {
    if (to < 0 || to >= slots.length || to === from) return;
    const next = [...slots];
    const [w] = next.splice(from, 1);
    next.splice(to, 0, w!);
    save(next);
  };
  const resize = (i: number) => (s: WidgetSize): void => save(slots.map((x, j) => (j === i ? { ...x, size: s } : x)) as WidgetSlot[], { reread: true });
  const add = (p: Pick): void => {
    setAdding(false);
    if (slots.some((w) => same(w, p))) return say(`${WIDGETS[p.kind].name} is on this dashboard already.`);
    send<{ version?: string }>('POST', `${api}/pin`, { kind: p.kind, ...(p.ref ? { ref: p.ref } : {}) })
      .then(() => refresh())
      .catch((e: Error) => say(e.message || 'That did not add.'));
  };
  const rename = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (name && name !== b.name) save(slots, { name });
  };
  const remove = (): void => {
    if (overview) {
      if (!window.confirm(`Give ${b.space ?? 'this space'}'s Overview the hub's layout back? Your layout goes for every member.`)) return;
      void send('DELETE', api).then(() => (setEditing(false), refresh()), (e: Error) => say(e.message || 'That did not reset.'));
      return;
    }
    if (!window.confirm(`Delete ${b.name}? ${b.space ? `It goes for every member of ${b.space}.` : 'This cannot be undone.'}`)) return;
    send('DELETE', api)
      .then(() => navigate(gone))
      .catch((e: Error) => say(e.message || 'That did not delete.'));
  };
  const copy = (): void => void send<{ href: string }>('POST', `${api}/copy`).then((r) => navigate(r.href), (e: Error) => say(e.message || 'That did not copy.'));
  const off = hidden?.includes(b.ref) ?? false;
  const hide = (): void => void hideTabs(off ? (hidden ?? []).filter((h) => h !== b.ref) : [...(hidden ?? []), b.ref]).then(() => refresh(), (e: Error) => say(e.message || 'That did not save.'));
  const from = b.canEdit ? (overview ? (b.hub ? "The hub lays it out from what the space holds, until you customize it." : 'Every member sees it as you laid it out.') : b.space ? 'Every member sees it here and beside Today.' : undefined) : overview ? undefined : 'Only its owner changes it.';
  const drag = (i: number) => ({
    draggable: editing,
    onDragStart: (e: DragEvent) => {
      dragged.current = i;
      e.dataTransfer.effectAllowed = 'move';
      setDropping(true);
    },
    onDragEnd: () => setDropping(false),
    onDragOver: (e: DragEvent) => dragged.current !== undefined && e.preventDefault(),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (dragged.current !== undefined) move(dragged.current, i);
      dragged.current = undefined;
      setDropping(false);
    },
  });
  return (
    <div className={`db-page${editing ? ' editing' : ''}${dropping ? ' dropping' : ''}${inSpace ? ' in-space' : ''}`}>
      {bar}
      <header className="db-head">
        {editing && !overview ? (
          <form className="db-name" onSubmit={rename} onBlur={(e) => e.currentTarget.requestSubmit()}>
            <input className="field" name="name" defaultValue={b.name} maxLength={120} aria-label="Dashboard name" required />
          </form>
        ) : inSpace ? null : (
          <h1 className="db-title">{b.name}</h1>
        )}
        {from ? <p className="db-from">{from}</p> : null}
        <span className="db-acts">
          {b.canEdit && editing ? (
            <>
              {overview && b.hub ? null : (
                <button type="button" className="btn ghost db-del" onClick={remove}>
                  <Icon name={overview ? 'undo' : 'trash'} size={13} />
                  {overview ? "Use the hub's layout" : 'Delete'}
                </button>
              )}
              <button type="button" className="btn" onClick={() => setAdding(true)}>
                <Icon name="plus" size={13} />
                Add a widget
              </button>
            </>
          ) : null}
          {b.canEdit ? (
            <button type="button" className={`btn${editing ? ' primary' : ''}`} aria-pressed={editing} onClick={() => (setEditing((x) => !x), setAdding(false))}>
              <Icon name={editing ? 'check' : 'pencil'} size={13} />
              {editing ? 'Done' : 'Customize'}
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={copy}>
                <Icon name="copy" size={13} />
                Copy to mine
              </button>
              {inSpace && !overview ? (
                <button type="button" className="btn ghost" aria-pressed={off} onClick={hide}>
                  <Icon name={off ? 'eye' : 'eyeoff'} size={13} />
                  {off ? 'Show beside Today' : 'Keep off my home'}
                </button>
              ) : null}
            </>
          )}
        </span>
      </header>
      {adding ? <Gallery has={(p) => slots.some((w) => same(w, p))} {...(inSpace ? { here: b.workspace } : {})} add={add} close={() => setAdding(false)} /> : null}
      {slots.length ? (
        <SpaceHere.Provider value={b.workspace}>
        <div className="db-grid" ref={grid}>
          {slots.map((w, i) => (
            <div key={`${w.kind}:${w.ref ?? ''}`} className={`db-cell s${spanOf(w.kind, w.size)}`} {...drag(i)}>
              <div className="db-in">
                {editing ? (
                  <CellEditContext.Provider value={{ label: label(w), size: resize(i), earlier: i > 0 ? () => move(i, i - 1) : undefined, later: i < slots.length - 1 ? () => move(i, i + 1) : undefined, remove: () => save(slots.filter((_, j) => j !== i)) }}>
                    <Widget slot={w} />
                    <Corner w={w} size={resize(i)} />
                  </CellEditContext.Provider>
                ) : (
                  <Widget slot={w} />
                )}
              </div>
            </div>
          ))}
        </div>
        </SpaceHere.Provider>
      ) : (
        <div className="db-empty">
          <Icon name="grid" size={20} />
          <p>{b.canEdit ? `Nothing on this dashboard yet. Add a widget${inSpace ? ', such as a part of this space' : ''}, or pin an item, a goal, or a program from its page.` : 'Nothing on this dashboard yet.'}</p>
          {b.canEdit && !adding ? (
            <button type="button" className="btn primary" onClick={() => (setEditing(true), setAdding(true))}>
              <Icon name="plus" size={13} />
              Add a widget
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
