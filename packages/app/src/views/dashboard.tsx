/**
 * A dashboard (VAN-5058 as VAN-5059 points 5 and 11 amend it): a tab
 * beside Today whose person lays it out. Its widgets sit in order across
 * a grid of four columns, each as wide as its size spans and as tall as its
 * content, packed tight (`board-pack.ts`); a narrower page has fewer
 * columns and caps the span. Its owner customizes it in place, with the
 * controls Today's widgets wear in their headers (`CellEditContext`): add
 * a widget, size it by its sizes or by dragging its corner, move it by
 * dragging or by its arrows, remove it, rename the dashboard, or delete it, and each change
 * saves at once. A
 * member of a space reads the space's dashboards and hides one or copies
 * it to make it their own.
 */
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type PointerEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { isUnread, type WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { WIDGETS, spanOf, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { Widget } from '../widgets/registry.tsx';
import { CellEditContext } from '../widgets/frame.tsx';
import { Gallery, type Pick } from '../widgets/gallery.tsx';
import { HomeTabsBar, hideTabs } from './home-tabs.tsx';
import { columnsOf, usePacking } from './board-pack.ts';

const same = (a: Pick, b: Pick): boolean => a.kind === b.kind && (a.ref ?? '') === (b.ref ?? '');
/** What a widget that points at one thing names it by: an item's key, else the name of what it read; its id when it could not be read. */
function thing(w: WidgetSlot): string | undefined {
  if (!w.ref) return undefined;
  if (w.kind === 'program') return isUnread(w.data) ? w.ref : w.data.name;
  if (w.kind === 'orrery' || w.kind === 'action') return isUnread(w.data) ? w.ref : w.data.title;
  return w.ref;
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

export function DashboardView({ view }: { readonly view: ViewOf<'dashboard'> }) {
  const b = view.board;
  const { refresh, say } = useActs();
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
    if (!window.confirm(`Delete ${b.name}? ${b.space ? `It goes for every member of ${b.space}.` : 'This cannot be undone.'}`)) return;
    send('DELETE', api)
      .then(() => navigate('/'))
      .catch((e: Error) => say(e.message || 'That did not delete.'));
  };
  const copy = (): void => void send<{ href: string }>('POST', `${api}/copy`).then((r) => navigate(r.href), (e: Error) => say(e.message || 'That did not copy.'));
  const hide = (): void => void hideTabs([...view.tabs.hidden.map((t) => t.ref), b.ref]).then(() => navigate('/'), (e: Error) => say(e.message || 'That did not hide.'));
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
    <div className={`db-page${editing ? ' editing' : ''}${dropping ? ' dropping' : ''}`}>
      <HomeTabsBar tabs={view.tabs} at={b.ref} />
      <header className="db-head">
        {editing ? (
          <form className="db-name" onSubmit={rename} onBlur={(e) => e.currentTarget.requestSubmit()}>
            <input className="field" name="name" defaultValue={b.name} maxLength={120} aria-label="Dashboard name" required />
          </form>
        ) : (
          <h1 className="db-title">{b.name}</h1>
        )}
        {b.space ? <p className="db-from">{b.canEdit ? `Shared with every member of ${b.space}` : `From ${b.space}. Only its owner changes it.`}</p> : null}
        <span className="db-acts">
          {b.canEdit && editing ? (
            <>
              <button type="button" className="btn ghost db-del" onClick={remove}>
                <Icon name="trash" size={13} />
                Delete
              </button>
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
              <button type="button" className="btn ghost" onClick={hide}>
                <Icon name="eyeoff" size={13} />
                Hide
              </button>
            </>
          )}
        </span>
      </header>
      {adding ? <Gallery has={(k) => slots.some((w) => w.kind === k)} add={add} close={() => setAdding(false)} /> : null}
      {slots.length ? (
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
      ) : (
        <div className="db-empty">
          <Icon name="grid" size={20} />
          <p>{b.canEdit ? 'Nothing on this dashboard yet. Add a widget, or pin an item, a goal, or a program from its page.' : 'Nothing on this dashboard yet.'}</p>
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
