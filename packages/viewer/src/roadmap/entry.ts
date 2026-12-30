/**
 * The roadmap bundle (VAN-3036): it mounts the roadmap surface on an
 * element, reads the kind's items through the page's own session, narrowed
 * by the tab's filters, and keeps them live from the kind's document
 * initiative and the reader's own. Opening an initiative's path keeps it in the
 * page's address as `outcome`, and the look the reader switched to as
 * `roadmap`, and the level the reader picked as `level`, and the field the lanes are read by as `lanes`, so a link opens on
 * them (VAN-3125, VAN-3166, VAN-3051). The app mounts it with
 * `vantageRoadmap.mount`, which hands back the teardown; a page the hub
 * draws marks its mount with `data-kind`, and the bundle mounts those on
 * load.
 */
import type { RoadmapLook } from '@vantage/model';
import { keepLive } from './live.ts';
import { hubSource, mapSource, type MapOf } from './source.ts';
import type { Picks } from './pick.ts';
import { RoadmapSurface, type SurfaceLook } from './surface.ts';

/** What a mount is of: the kind, what it draws, the filters, and the live initiative. */
export interface RoadmapMountOptions {
  readonly kind: string;
  readonly title?: string;
  readonly look: string;
  /** The initiative a path follows. */
  readonly toward?: string;
  readonly query: Readonly<Record<string, string>>;
  readonly events?: string;
  readonly pick: boolean;
  /** The page's picks, when the reader may act on many items: every look draws a box on each open item. */
  readonly picks?: Picks;
  /** A view of a list's tab (VAN-3168): the tab names the look, and Ranked shows only the mount's kind. */
  readonly view?: true;
  /** A space's map in place of a kind's roadmap (VAN-3126); an opened place stays in the address as `lane`. */
  readonly map?: MapOf;
  /** With no kind, the space whose programs the Schedule draws. */
  readonly space?: string;
  /** The session's CSRF token, for a write the surface makes; else the page's meta tag. */
  readonly csrf?: string;
  /** A page's own bar, which the look bar joins so the controls take one row. */
  readonly barAt?: HTMLElement;
  /** Told when the reader switches the look, so the page can show what goes with it. */
  readonly onLook?: (look: string) => void;
}

/** The bundle's one entry, on `window.vantageRoadmap`. */
export interface RoadmapBundle {
  /** Mounts the surface on the element; the answer takes it down again. */
  readonly mount: (el: HTMLElement, o: RoadmapMountOptions) => () => void;
}

const LOOKS: readonly SurfaceLook[] = ['plan', 'schedule', 'initiatives', 'ranked', 'timeline', 'path', 'flow', 'lanes'];
/** The looks the reader switches between, kept in the address. */
const SWITCHED: readonly string[] = ['plan', 'schedule', 'initiatives', 'timeline'];

/** What a mount opens on: the look the address keeps, else the mount's own, else the Schedule. A lineup's lanes stay lanes, and a list's view is the look its tab names. */
function lookOf(o: RoadmapMountOptions): SurfaceLook {
  const own = LOOKS.find((l) => l === o.look) ?? 'schedule';
  const kept = new URL(location.href).searchParams.get('roadmap') ?? '';
  return !o.view && own !== 'lanes' && own !== 'flow' && SWITCHED.includes(kept) ? (kept as SurfaceLook) : own;
}

function mount(el: HTMLElement, o: RoadmapMountOptions): () => void {
  const csrf = o.csrf ?? document.querySelector<HTMLMetaElement>('meta[name=csrf]')?.content;
  const look = lookOf(o);
  const asked = new URL(location.href).searchParams.get('outcome') ?? undefined;
  const outcome = look === 'path' ? o.toward : asked;
  const find = new URL(location.href).searchParams.get('find') ?? undefined;
  const start = new URL(location.href).searchParams.get('start') ?? undefined;
  const level = new URL(location.href).searchParams.get('level') ?? undefined;
  const lanes = new URL(location.href).searchParams.get('lanes') ?? undefined;
  const place = o.map ? (new URL(location.href).searchParams.get('lane') ?? undefined) : undefined;
  const keep = (name: string, value: string | undefined): void => {
    const u = new URL(location.href);
    if (value) u.searchParams.set(name, value);
    else u.searchParams.delete(name);
    history.replaceState(history.state, '', u);
  };
  const source = o.map ? mapSource('/api/v1', o.map, csrf) : hubSource('/api/v1', o.kind, { ...o.query }, csrf, o.space);
  const surface = new RoadmapSurface(source, {
    ...(o.title ? { title: o.title } : {}),
    look,
    ...(outcome ? { outcome } : {}),
    ...(o.pick && o.picks ? { picks: o.picks } : {}),
    ...(o.view ? { view: o.kind ? { kind: o.kind } : {} } : {}),
    ...(level ? { level } : {}),
    onLevel: (id) => keep('level', id),
    ...(lanes ? { lanes } : {}),
    onLanes: (field) => keep('lanes', field),
    onOutcome: (key) => keep('outcome', key),
    onLook: (id) => (keep('roadmap', id), o.onLook?.(id)),
    ...(place ? { place } : {}),
    ...(o.map ? { onPlace: (id: string | undefined) => keep('lane', id) } : {}),
    ...(o.barAt ? { barAt: o.barAt } : {}),
    ...(find ? { find } : {}),
    onFind: (text) => keep('find', text),
    // A start stays in the address while its sheet is open, so a mount made again opens it again; once it closes, a reload opens none.
    ...(start ? { start, onStarted: () => keep('start', undefined) } : {}),
  });
  el.replaceChildren(surface.el);
  void surface.load();
  const stop = keepLive(surface, { ...(o.events ? { events: o.events } : {}), person: source.schedule !== undefined });
  return () => {
    stop();
    surface.close();
    el.replaceChildren();
  };
}

/** A mount a page the hub draws, its options in its data attributes. */
function mountMarked(el: HTMLElement): void {
  const d = el.dataset;
  mount(el, {
    kind: d['kind'] ?? '',
    ...(d['title'] ? { title: d['title'] } : {}),
    look: d['look'] ?? 'timeline',
    ...(d['toward'] ? { toward: d['toward'] } : {}),
    query: JSON.parse(d['query'] ?? '{}') as Record<string, string>,
    ...(d['events'] ? { events: d['events'] } : {}),
    pick: d['pick'] === '1',
  });
}

(window as unknown as { vantageRoadmap: RoadmapBundle }).vantageRoadmap = { mount };
for (const el of document.querySelectorAll<HTMLElement>('.rm-mount[data-kind]')) mountMarked(el);
