/**
 * The Display popover (VAN-5017): what the view shows, the reader's own
 * until an author sets it for everyone. Each change is saved to the
 * reader's preferences (one name per view, keyed by place) and the page
 * reads again; Reset drops the reader's own; an author sets the default for
 * everyone on the space. A view picked from the tabs is remembered once
 * the page has drawn it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { VIEW_TEXT, type DisplayOptions, type ViewId } from '../../../../hub/src/web/list/display.ts';
import type { WorkPop } from '../../../../hub/src/web/work-page.ts';
import { DisplayPop, MenuButton, Segmented } from '../../kit/controls.tsx';
import { get, send } from '../../lib/api.ts';
import { useActs } from '../../lib/acts.tsx';
import { here, navigate } from '../../lib/router.ts';

type Prefs = Readonly<Record<string, unknown>>;
type ByPlace = Readonly<Record<string, unknown>>;

const prefs = async (): Promise<Prefs> => (await get<{ prefs?: Prefs }>('/api/v1/me/prefs')).prefs ?? {};
const at = (p: Prefs, name: string): Record<string, unknown> => ({ ...((p[name] as ByPlace | undefined) ?? {}) });

/** What the display is now, the shape a preference keeps. */
const nowOf = (pop: WorkPop) => ({ group: pop.display.group, lanes: pop.display.lanes, order: pop.display.order, props: pop.display.props, density: pop.display.density });

/** Keeps a change to the reader's own display at this place, a view they picked, or both. */
async function keep(pop: WorkPop, patch: Readonly<Record<string, unknown>> | null, view?: ViewId): Promise<void> {
  const p = await prefs();
  const body: Record<string, unknown> = {};
  if (patch) {
    const name = `display.${pop.display.view}`;
    body[name] = { ...at(p, name), [pop.place]: { ...nowOf(pop), ...patch } };
  }
  if (view) body['display.view'] = { ...at(p, 'display.view'), [pop.place]: view };
  await send('PUT', '/api/v1/me/prefs', body);
}

/** Remembers the view the address named, once the page has drawn it, so the reader opens on it next. */
export function useRememberView(pop: WorkPop | undefined, view: ViewId | undefined): void {
  useEffect(() => {
    if (pop && view) keep(pop, null, view).catch(() => undefined);
  }, [pop?.place, view]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Remembers the board view the address opened, so the reader opens on it next (VAN-3101). */
export function useRememberBoard(place: string | undefined, id: string | undefined): void {
  useEffect(() => {
    if (!place || !id) return;
    prefs()
      .then((p) => send('PUT', '/api/v1/me/prefs', { 'board.view': { ...at(p, 'board.view'), [place]: id } }))
      .catch(() => undefined);
  }, [place, id]);
}

const Row = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="pr">
    <span>{label}</span>
    {children}
  </div>
);

export function DisplayPopover({ o, pop }: { readonly o: DisplayOptions; readonly pop: WorkPop }) {
  const { refresh } = useActs();
  const [said, setSaid] = useState<string | null>(null);
  const d = pop.display;
  const laid = d.view !== 'timeline';
  /** Draws the page again on the reader's display: the address no longer names a view. */
  const again = async (): Promise<void> => {
    const u = new URL(here(), location.origin);
    u.searchParams.delete('view');
    navigate(`${u.pathname}${u.search}`, { replace: true });
    await refresh();
  };
  const change = (patch: Readonly<Record<string, unknown>> | null, view?: ViewId): void => {
    keep(pop, patch, view)
      .then(again)
      .catch((e: unknown) => setSaid(e instanceof Error ? e.message : 'That was not saved.'));
  };
  const reset = (): void => {
    prefs()
      .then((p) => {
        const name = `display.${d.view}`;
        const rec = at(p, name);
        const vs = at(p, 'display.view');
        delete rec[pop.place];
        delete vs[pop.place];
        return send('PUT', '/api/v1/me/prefs', { [name]: rec, 'display.view': vs });
      })
      .then(again)
      .catch((e: unknown) => setSaid(e instanceof Error ? e.message : 'That was not reset.'));
  };
  const share = (): void => {
    if (!pop.sharedApi) return;
    send('PUT', pop.sharedApi, { view: d.view, display: nowOf(pop) })
      .then(() => setSaid("Set as everyone's default. A reader's own choice still wins."))
      .catch((e: unknown) => setSaid(e instanceof Error ? e.message : 'That was not set.'));
  };
  const toggle = (id: string): void => {
    const on = !d.props.includes(id);
    const props = [...d.props.filter((x) => x !== id), ...(on ? [id] : [])].sort((a, b) => o.props.findIndex((p) => p.id === a) - o.props.findIndex((p) => p.id === b));
    change({ props });
  };
  const note = d.source === 'mine' ? `Yours alone${pop.sharedApi ? ' until you set it for everyone' : ''}. Everyone's default: ${pop.sharedWords}.` : `Everyone's default: ${pop.sharedWords}. A change here is yours alone.`;
  return (
    <DisplayPop>
      <div className="disp">
        <Row label="Layout">
          <MenuButton label={VIEW_TEXT[d.view]} ariaLabel="Layout" items={o.views.map((v) => ({ label: VIEW_TEXT[v], value: v, checked: v === d.view }))} onPick={(v) => change(null, v as ViewId)} />
        </Row>
        {d.view === 'board' ? (
          <Row label="Columns">
            <span className="pr-fixed">The lifecycle</span>
          </Row>
        ) : laid && d.view !== 'table' && d.view !== 'tree' && d.view !== 'focus' ? (
          <Row label="Grouping">
            <MenuButton label="Grouping" ariaLabel="Grouping" items={o.groups.map((g) => ({ label: g.text, value: g.id, checked: g.id === d.group }))} onPick={(v) => change({ group: v })} />
          </Row>
        ) : null}
        {d.view === 'board' ? (
          <Row label="Swimlanes">
            <MenuButton
              label="Swimlanes"
              ariaLabel="Swimlanes"
              items={[{ label: 'None', value: 'none', checked: d.lanes === 'none' }, ...o.groups.filter((g) => g.id !== 'none' && g.id !== d.group && g.id !== 'state' && g.id !== 'class').map((g) => ({ label: `By ${g.text.toLowerCase()}`, value: g.id, checked: g.id === d.lanes }))]}
              onPick={(v) => change({ lanes: v })}
            />
          </Row>
        ) : null}
        {laid && d.view !== 'backlog' ? (
          <Row label="Ordering">
            <MenuButton label="Ordering" ariaLabel="Ordering" items={o.orders.map((x) => ({ label: x.text, value: x.id, checked: x.id === d.order }))} onPick={(v) => change({ order: v })} />
          </Row>
        ) : null}
        {laid ? (
          <Row label="Density">
            <Segmented
              label="Density"
              options={[
                { label: 'Comfortable', value: 'comfortable', pressed: d.density === 'comfortable' },
                { label: 'Compact', value: 'compact', pressed: d.density === 'compact' },
              ]}
              onPick={(v) => change({ density: v })}
            />
          </Row>
        ) : null}
        {laid ? (
          <>
            <hr />
            <div className="pr">
              <span>Properties</span>
            </div>
            <div className="props" role="group" aria-label="Properties shown">
              {o.props.map((p) => (
                <button key={p.id} type="button" className="chip" aria-pressed={d.props.includes(p.id)} onClick={() => toggle(p.id)}>
                  {p.text}
                </button>
              ))}
            </div>
          </>
        ) : null}
        <hr />
        <div className="pf">
          <button type="button" className="btn sm" disabled={d.source !== 'mine'} onClick={reset}>
            Reset to default
          </button>
          {pop.sharedApi ? (
            <button type="button" className="btn sm" onClick={share}>
              Set default for everyone
            </button>
          ) : null}
        </div>
        <p className="pnote" role="status">
          {said ?? note}
        </p>
      </div>
    </DisplayPop>
  );
}
