/**
 * A dashboard (VAN-5058 as VAN-5059 points 5, 11, and 12 amend it): a
 * person's own is a tab beside Today, and a space's is a tab on the
 * space's page, its Overview first. Its widgets sit in order on a board
 * of twelve columns, under the sections that head them
 * (`dashboard-grid.tsx`), and its panels read over the range and choices
 * on its header line (`dashboard-bar.tsx`, VAN-5072). Its owner customizes
 * it in place, with the controls Today's widgets wear in their headers
 * (`CellEditContext`): add a widget, build a panel or a section, size it
 * by its sizes or widths or by dragging its corner, move it by dragging or
 * by its arrows, remove it, rename the dashboard, or delete it, and each
 * change saves at once. The Overview keeps its name; while the hub lays it out
 * there is nothing to remove, and once its owner changed it they may give
 * it the hub's layout back. A member of a space reads the space's
 * dashboards, keeps one off their home, or copies it to make it their own.
 */
import { PageHeader } from '../kit/marks.tsx';
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DashboardBoard } from '../../../hub/src/web/dashboard-model.ts';
import { isUnread, type WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { WIDGETS, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { type WidgetIn } from '../../../hub/src/dashboards/model.ts';
import { DEFAULT_RANGE, type DashboardFilters } from '../../../hub/src/dashboards/range.ts';
import type { Width } from '../../../hub/src/widgets/panel/names.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { HealthLine, SpaceHere } from '../widgets/space.tsx';
import { StartApart } from '../widgets/space-moves.tsx';
import { Gallery, type Pick } from '../widgets/gallery.tsx';
import { PanelBuilder, type Draft } from '../widgets/panel-builder.tsx';
import { HomeSwitch, hideTabs } from './home-tabs.tsx';
import { ShareDashboard } from './dashboard-share.tsx';
import { usePacking } from './board-pack.ts';
import { Board } from './dashboard-grid.tsx';
import { FilterBar } from './dashboard-bar.tsx';
import { usePhone } from '../frame/page-bar.ts';
import { RunningSprints } from './sprint-lines.tsx';

/** Whether a dashboard holds a pick already; it may hold any number of panels and sections. */
const same = (a: Pick, b: Pick): boolean => a.kind !== 'panel' && a.kind !== 'section' && a.kind === b.kind && (a.ref ?? '') === (b.ref ?? '');
const built = (k: Pick['kind']): k is 'panel' | 'section' => k === 'panel' || k === 'section';
/** What a widget that points at one thing names it by: an item's key, else the name of what it read; its id when it could not be read. */
function thing(w: WidgetSlot): string | undefined {
  if (!w.ref || 'failed' in w) return w.ref;
  if (w.kind === 'program' || w.kind === 'orrery') return isUnread(w.data) ? w.ref : w.data.name;
  if (w.kind === 'action' || w.kind === 'report') return isUnread(w.data) ? w.ref : w.data.title;
  if (w.kind === 'analytics') return isUnread(w.data) ? w.ref : `${w.data.what}, ${w.data.zoom}`;
  if (w.kind === 'item') return w.ref;
  return !w.data || isUnread(w.data) || !('space' in w.data) ? w.ref : w.data.space.name;
}
const label = (w: WidgetSlot): string => w.title ?? [WIDGETS[w.kind].name, thing(w)].filter(Boolean).join(' ');
/** A widget as a save sends it: what it points at, its words, and a panel's width, source, and view. */
const keptOne = (w: WidgetSlot): WidgetIn => ({ kind: w.kind, ...(w.kind === 'panel' ? {} : { size: w.size }), ...(w.ref ? { ref: w.ref } : {}), ...(w.title ? { title: w.title } : {}), ...(w.subtitle ? { subtitle: w.subtitle } : {}), ...(w.width ? { width: w.width } : {}), ...(w.panel?.range ? { range: w.panel.range } : {}), ...(w.panel ? { source: w.panel.source, view: w.panel.view } : {}) });
const kept = (ws: readonly WidgetSlot[]): WidgetIn[] => ws.map(keptOne);
const draftOf = (w: WidgetSlot): Draft => ({ kind: w.kind === 'section' ? 'section' : 'panel', title: w.title, subtitle: w.subtitle, width: w.width, source: w.panel?.source, view: w.panel?.view });

/** A person's own dashboard, beside Today. */
export function DashboardPage({ view }: { readonly view: ViewOf<'dashboard'> }) {
  return <DashboardView board={view.board} bar={<HomeSwitch tabs={view.tabs} at={view.board.ref} />} gone="/" hidden={view.tabs.hidden.map((t) => t.ref)} />;
}

/**
 * A dashboard and its controls. `bar` is how the reader moves between
 * dashboards: the switcher beside Today, at the start of the dashboard's
 * own header line, or a space's tab row. `gone` is where the page goes
 * once it is deleted; `hidden` is what the reader keeps off their home.
 * `head` draws the page's header with the tab row and the controls on its
 * title line, where the dashboard is a tab of a space's page, which has
 * its own header: Customize sits on the title itself, and an Overview that
 * holds how the space is going leads with its word and first sentence
 * (VAN-5067); else the dashboard's name is the header.
 */
export interface SpaceHead {
  readonly actions: ReactNode;
  readonly from: string | undefined;
  readonly mode: ReactNode;
  readonly line: ReactNode | undefined;
}
export function DashboardView({ board: b, bar, gone, hidden, head }: { readonly board: DashboardBoard; readonly bar: ReactNode; readonly gone: string; readonly hidden: readonly string[]; readonly head?: (h: SpaceHead) => ReactNode }) {
  const { refresh, say } = useActs();
  const overview = b.overview === true;
  const inSpace = head !== undefined;
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [building, setBuilding] = useState<{ readonly at?: number; readonly draft: Draft } | undefined>(undefined);
  const [slots, setSlots] = useState(b.widgets);
  const version = useRef(b.version);
  const dragged = useRef<number | undefined>(undefined);
  const grid = useRef<HTMLDivElement>(null);
  usePacking(grid, `${editing ? 'e' : 'v'}:${slots.map((w) => `${w.kind}${w.ref ?? ''}${w.size}${w.width ?? ''}${w.title ?? ''}`).join(',')}`);
  const api = `/api/v1/dashboards/${encodeURIComponent(b.workspace)}/${encodeURIComponent(b.slug)}`;
  useEffect(() => {
    setSlots(b.widgets);
    version.current = b.version;
  }, [b]);
  /** Saves the dashboard as it now stands; a change that needs data the page does not hold reads the page again. */
  const save = (next: readonly WidgetSlot[], o: { readonly name?: string; readonly reread?: boolean } = {}): void => {
    setSlots(next);
    put(kept(next), o);
  };
  /** Saves the widgets as given, with the dashboard's own range and choices, or `filters` in their place. */
  const put = (widgets: readonly WidgetIn[], o: { readonly name?: string; readonly reread?: boolean; readonly filters?: DashboardFilters } = {}): void => {
    send<{ version?: string }>('PUT', api, { name: o.name ?? b.name, widgets, ...(o.filters ?? b.filters?.saved ?? {}), version: version.current })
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
  const widen = (i: number) => (w: Width): void => save(slots.map((x, j) => (j === i ? { ...x, width: w } : x)) as WidgetSlot[]);
  /** A panel or a section from the builder, at its place or at the end, saved and read again. */
  const keep = (w: WidgetIn): void => {
    const at = building?.at;
    setBuilding(undefined);
    const now = kept(slots);
    put(at === undefined ? [...now, w] : now.map((x, j) => (j === at ? w : x)), { reread: true });
  };
  const add = (p: Pick): void => {
    setAdding(false);
    if (built(p.kind)) return setBuilding({ draft: { kind: p.kind } });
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
  const off = hidden.includes(b.ref);
  const phone = usePhone();
  const hide = (): void => void hideTabs(off ? hidden.filter((h) => h !== b.ref) : [...hidden, b.ref]).then(() => refresh(), (e: Error) => say(e.message || 'That did not save.'));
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
  const name = editing && !overview ? (
    <form className="db-name" onSubmit={rename} onBlur={(e) => e.currentTarget.requestSubmit()}>
      <input className="field" name="name" defaultValue={b.name} maxLength={120} aria-label="Dashboard name" required />
    </form>
  ) : undefined;
  const customize = b.canEdit ? (
    <button type="button" className={`btn${editing ? ' primary' : ''}`} aria-pressed={editing} onClick={() => (setEditing((x) => !x), setAdding(false))}>
      <Icon name={editing ? 'check' : 'pencil'} size={13} />
      {editing ? 'Done' : 'Customize'}
    </button>
  ) : null;
  const health = overview ? slots.find((w) => w.kind === 'space-health') : undefined;
  const healthRead = health?.kind === 'space-health' && 'data' in health && health.data && !isUnread(health.data) && health.data.space.slug === b.workspace ? health.data : undefined;
  const healthData = healthRead?.health;
  const apart = new Set(slots.flatMap((w) => (w.kind === 'space-start' && 'data' in w && w.data && !isUnread(w.data) ? [w.data.space.slug] : [])));
  const actions = (
    <>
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
    {b.canEdit && inSpace && b.space && !editing ? <ShareDashboard workspace={b.workspace} slug={b.slug} space={b.space} /> : null}
    {b.canEdit ? (
      inSpace ? null : customize
    ) : (
      <>
        <button type="button" className="btn" onClick={copy}>
          <Icon name="copy" size={13} />
          Copy to mine
        </button>
        {/* A member hides a space's dashboard from their home, but not its Overview, which is the space's page; a reader a bundle shares it with hides any (VAN-5079). */}
        {b.space && !(inSpace && overview) ? (
          <button type="button" className="btn ghost" aria-pressed={off} onClick={hide}>
            <Icon name={off ? 'eye' : 'eyeoff'} size={13} />
            {off ? 'Show beside Today' : 'Keep off my home'}
          </button>
        ) : null}
      </>
    )}
    </>
  );
  return (
    <div className={`db-page${editing ? ' editing' : ''}${dropping ? ' dropping' : ''}${inSpace ? ' in-space' : ''}`}>
      {/* A space's page holds its tabs on its title line with the rest of its controls (VAN-5067: one line of controls). */}
      {head
        ? head({
            actions: (
              <>
                {bar}
                {actions}
                {phone ? customize : null}
              </>
            ),
            from,
            mode: phone ? undefined : customize,
            line: healthData ? <HealthLine h={healthData} /> : undefined,
          })
        : null}
      {head ? null : <PageHeader lead={bar} title={b.name} {...(name ? { editor: name } : {})} {...(from ? { about: from } : {})} actions={actions} />}
      {(head && name) || b.filters ? (
        <div className="db-head">
          {head ? name : null}
          {b.filters ? <FilterBar f={b.filters} editing={editing && b.canEdit} keep={(filters) => put(kept(slots), { reread: true, filters })} /> : null}
        </div>
      ) : null}
      {adding ? <Gallery has={(p) => slots.some((w) => same(w, p))} {...(inSpace ? { here: b.workspace } : {})} add={add} close={() => setAdding(false)} /> : null}
      {building ? (
        <PanelBuilder
          start={building.draft}
          here={b.workspace}
          range={b.filters?.range ?? DEFAULT_RANGE}
          picks={Object.fromEntries((b.filters?.vars ?? []).map((v) => [v.id, v.picked]))}
          vars={b.filters?.saved.vars ?? []}
          save={keep}
          close={() => setBuilding(undefined)}
        />
      ) : null}
      {slots.length ? (
        <SpaceHere.Provider value={b.workspace}>
        <StartApart.Provider value={apart}>
        <div className="db-board" ref={grid}>
          <Board
            board={b.ref}
            {...(head && healthRead?.sprints && !editing ? { runs: <RunningSprints s={healthRead.sprints} /> } : {})}
            slots={slots}
            editing={editing}
            acts={{
              drag,
              size: (i) => (to) => (slots[i]!.kind === 'panel' ? widen(i)(to as Width) : resize(i)(to as WidgetSize)),
              cell: (i) => {
                const w = slots[i]!;
                return {
                  label: label(w),
                  size: resize(i),
                  earlier: i > 0 ? () => move(i, i - 1) : undefined,
                  later: i < slots.length - 1 ? () => move(i, i + 1) : undefined,
                  remove: () => save(slots.filter((_, j) => j !== i)),
                  ...(w.kind === 'panel' ? { width: { now: w.width ?? '1/2', set: widen(i) } } : {}),
                  ...(built(w.kind) ? { edit: () => setBuilding({ at: i, draft: draftOf(w) }) } : {}),
                };
              },
            }}
          />
        </div>
        </StartApart.Provider>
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
