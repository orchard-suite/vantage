/**
 * The admin console's sections under the Settings nav, for Platform admins only
 * (the Control room is admin-pane/model.ts), as models the app draws. Workspaces
 * is the deployment as a map: every workspace a block sized by what it
 * holds on disk, colored by kind, with its owner on it, then every
 * workspace ranked by bytes, and a search of workspaces, people, and
 * diagrams. People ranks everyone who signed in. Connectors and
 * publications holds what comes in and goes out (approve or stop each).
 * A workspace opens its own page (admin-workspace.ts), a person
 * theirs (admin-person.ts). Every button calls the admin API under the
 * same checks as any client.
 */
import { sumDisk, type AdminWorkspace, type FoundDiagram, type Footprint } from './admin-data.ts';
import { flowsModel, type AdminConnector, type AdminPublication, type FlowsModel } from './admin-flows.ts';
import { plural, when } from './library.ts';
import { bytes, diskWhole, personRows, wsAdminHref, wsMarks, wsRows, wsTone, type DiskWhole, type MapTile, type PersonRow, type WsRow } from './admin-view.ts';

/** A workspace takes a block on the map once it holds at least this share of the deployment; smaller ones are only in the list. */
const MAP_SHARE = 0.01;

/** A diagram a search found by its name. */
export interface FoundLine {
  readonly name: string;
  readonly href: string;
  readonly space: { readonly name: string; readonly href: string };
  readonly maker?: string;
  readonly changed: string;
}

/** Workspaces at /admin/workspaces: the deployment and every workspace in it, or what a search found. */
export type AdminWorkspacesModel =
  | { readonly find: { readonly query: string; readonly workspaces: readonly WsRow[]; readonly people: readonly PersonRow[]; readonly diagrams: readonly FoundLine[] } }
  | {
      readonly total: string;
      readonly count: number;
      readonly diagrams: number;
      readonly disk: DiskWhole;
      /** Workspaces deleted and waiting for their purge. */
      readonly purging: number;
      /** The map's tiles, and what only the list shows. */
      readonly map: { readonly tiles: readonly MapTile[]; readonly rest: string };
      readonly live: readonly WsRow[];
      readonly off: readonly WsRow[];
    };

function workspaceTile(w: AdminWorkspace): MapTile {
  const owner = w.kind === 'personal' ? `Personal, ${w.owner ?? 'nobody'}` : (w.owner ?? 'No owner');
  return {
    href: wsAdminHref(w.slug),
    bytes: w.bytes,
    tone: wsTone(w),
    name: w.name,
    lines: [
      [bytes(w.bytes), ` · ${plural(w.diagrams, 'diagram')}`],
      ['', owner],
    ],
    tags: wsMarks(w),
    title: `${w.name}: ${bytes(w.bytes)}, ${plural(w.diagrams, 'diagram')}, ${owner}`,
  };
}

function deploymentMap(list: readonly AdminWorkspace[], all: number): { tiles: MapTile[]; rest: string } {
  const shown = list.filter((w) => all > 0 && w.bytes / all >= MAP_SHARE);
  const rest = list.length - shown.length;
  const empty = list.filter((w) => !w.bytes).length;
  return {
    tiles: shown.map(workspaceTile),
    rest: rest ? `Only in the list below: ${[rest - empty ? `${plural(rest - empty, 'space')} under 1%` : '', empty ? plural(empty, 'empty space') : ''].filter(Boolean).join(' and ')}.` : '',
  };
}

function found(fp: Footprint, q: string, list: readonly FoundDiagram[], now: number): AdminWorkspacesModel {
  const needle = q.toLowerCase();
  return {
    find: {
      query: q,
      workspaces: wsRows(fp.workspaces.filter((w) => w.name.toLowerCase().includes(needle) || w.slug.includes(needle)), now),
      people: personRows(fp.people.filter((p) => p.name.toLowerCase().includes(needle) || (p.email ?? '').toLowerCase().includes(needle)), false),
      diagrams: list.map((d) => ({ name: d.name, href: `/w/${encodeURIComponent(d.workspaceSlug)}/${encodeURIComponent(d.slug)}`, space: { name: d.workspaceName, href: wsAdminHref(d.workspaceSlug) }, ...(d.maker ? { maker: d.maker } : {}), changed: when(d.updatedAt, now).toLowerCase() })),
    },
  };
}

export function adminWorkspacesModel(fp: Footprint, search: { readonly query: string; readonly found: readonly FoundDiagram[] } | undefined, now = Date.now()): AdminWorkspacesModel {
  if (search) return found(fp, search.query, search.found, now);
  const all = fp.workspaces.reduce((s, w) => s + w.bytes, 0);
  const off = fp.workspaces.filter((w) => w.disabledAt);
  return {
    total: bytes(all),
    count: fp.workspaces.length,
    diagrams: fp.workspaces.reduce((s, w) => s + w.diagrams, 0),
    disk: diskWhole(sumDisk(fp.workspaces.map((w) => w.disk)), all),
    purging: off.filter((w) => w.purgeAfter).length,
    map: deploymentMap(fp.workspaces, all),
    live: wsRows(fp.workspaces.filter((w) => !w.disabledAt), now),
    off: wsRows(off, now),
  };
}
