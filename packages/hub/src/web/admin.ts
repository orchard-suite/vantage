/**
 * The admin console's sections under the Settings nav, for org admins only
 * (the Overview is admin-overview.ts), as models the app draws. Workspaces
 * is the deployment as a map: every workspace a block sized by what it
 * holds on disk, colored by kind, with its owner on it, then every
 * workspace ranked by bytes, and a search of workspaces, people, and
 * diagrams. People ranks everyone who signed in. Connectors and
 * publications holds what comes in and goes out (approve or stop each).
 * Hub settings holds the organization's pins and the rules the deployment
 * set. A workspace opens its own page (admin-workspace.ts), a person
 * theirs (admin-person.ts). Every button calls the admin API under the
 * same checks as any client.
 */
import { APPROVAL_RULE } from './admin-work.ts';
import type { Config } from '../config.ts';
import { sumDisk, type AdminWorkspace, type FoundDiagram, type Footprint } from './admin-data.ts';
import { flowsModel, type AdminConnector, type AdminPublication, type FlowsModel } from './admin-flows.ts';
import { plural, when } from './library.ts';
import { bytes, diskWhole, personRows, wsAdminHref, wsMarks, wsRows, wsTone, type DiskWhole, type MapTile, type PersonRow, type WsRow } from './admin-view.ts';
import type { FavoritesSetting } from '../favorites/model.ts';
import { clockOf } from '../day.ts';
import { nextFire } from '../worker/cron.ts';

export type AdminPolicy = Pick<Config, 'TEAM_WORKSPACES' | 'PUBLICATION_APPROVAL' | 'CONNECTOR_APPROVAL' | 'GUEST_LINKS' | 'SIGN_IN_GROUPS' | 'AI_BASE_URL' | 'AI_MODEL' | 'TIME_ZONE' | 'REVIEW_CRON'>;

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
    rest: rest ? `Only in the list below: ${[rest - empty ? `${plural(rest - empty, 'workspace')} under 1%` : '', empty ? plural(empty, 'empty workspace') : ''].filter(Boolean).join(' and ')}.` : '',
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

/** People at /admin/people: everyone who signed in, by what they own. */
export interface AdminPeopleModel {
  readonly active: number;
  /** Only admins and the people they let make team workspaces. */
  readonly granted: boolean;
  readonly rows: readonly PersonRow[];
}

export function adminPeopleModel(fp: Footprint, policy: Pick<AdminPolicy, 'TEAM_WORKSPACES'>): AdminPeopleModel {
  const granted = policy.TEAM_WORKSPACES === 'granted';
  return { active: fp.people.filter((p) => !p.disabled).length, granted, rows: personRows(fp.people, granted) };
}

/** What needs an admin now about what flows in and out: approvals and runs that failed; empty when nothing does. */
export function flowAttention(policy: Pick<AdminPolicy, 'CONNECTOR_APPROVAL' | 'PUBLICATION_APPROVAL'>, connectors: readonly AdminConnector[], publications: readonly AdminPublication[]): string[] {
  const waitIn = policy.CONNECTOR_APPROVAL ? connectors.filter((c) => c.row.approval === 'pending' && !c.workspaceOff).length : 0;
  const waitOut = policy.PUBLICATION_APPROVAL ? publications.filter((p) => p.row.approval === 'pending' && !p.workspaceOff).length : 0;
  const failed = connectors.filter((c) => c.row.last_run?.status === 'failed').length + publications.filter((p) => p.row.last_run?.status === 'failed').length;
  return [
    waitIn ? `${plural(waitIn, 'connector')} ${waitIn === 1 ? 'waits' : 'wait'} for approval` : '',
    waitOut ? `${plural(waitOut, 'publication')} ${waitOut === 1 ? 'waits' : 'wait'} for approval` : '',
    failed ? `${plural(failed, 'run')} failed last time` : '',
  ].filter(Boolean);
}

/** Connectors and publications at /admin/flows: what comes in and what goes out, each to approve or stop. */
export interface AdminFlowsModel {
  readonly sub: readonly string[];
  readonly needs: readonly string[];
  readonly flows: FlowsModel;
}

export function adminFlowsModel(policy: AdminPolicy, connectors: readonly AdminConnector[], publications: readonly AdminPublication[], now = Date.now()): AdminFlowsModel {
  return {
    sub: [plural(connectors.length, 'connector'), plural(publications.length, 'publication'), policy.CONNECTOR_APPROVAL ? 'Connectors send once approved' : 'Connectors send without approval', policy.PUBLICATION_APPROVAL ? 'Publications run once approved' : 'Publications run without approval'],
    needs: flowAttention(policy, connectors, publications),
    flows: flowsModel(connectors, publications, policy, now, true, { in: 'No connectors yet. They show up when an author adds one to a workspace.', out: 'No publications yet. They show up when an author sets one up.' }),
  };
}

/** Hub settings at /admin/settings: the organization's pins (VAN-5012), and how the deployment is set. */
export interface AdminHubModel {
  readonly favorites: FavoritesSetting;
  /** Every workspace a pin may name: enabled ones, team workspaces first, by name. */
  readonly targets: readonly { readonly slug: string; readonly name: string }[];
  readonly rules: readonly (readonly [string, string])[];
}

/** When the nightly review runs, as the cron reads it in the hub's zone, and its next run. */
function reviewRule(p: AdminPolicy, now: number): string {
  const next = nextFire(p.REVIEW_CRON, new Date(now));
  return `${p.REVIEW_CRON}, ${next ? `next ${clockOf(next)}` : 'never in the next four years'}`;
}

export function adminHubModel(fp: Footprint, p: AdminPolicy, favorites: FavoritesSetting, now = Date.now()): AdminHubModel {
  return {
    favorites,
    targets: fp.workspaces
      .filter((w) => !w.disabledAt)
      .sort((a, b) => Number(a.kind === 'personal') - Number(b.kind === 'personal') || a.name.localeCompare(b.name))
      .map((w) => ({ slug: w.slug, name: w.name })),
    rules: [
      ['Team workspaces', p.TEAM_WORKSPACES === 'everyone' ? 'Anyone signed in may make one' : 'Admins and the people you let'],
      ['Publications', p.PUBLICATION_APPROVAL ? 'Run once an admin approves' : 'Run without approval'],
      ['Connectors', p.CONNECTOR_APPROVAL ? 'Send once an admin approves' : 'Send without approval'],
      ['Approving work', APPROVAL_RULE],
      ['Guest links', p.GUEST_LINKS ? 'Allowed' : 'Off on this hub'],
      ['AI revisions from comments', p.AI_BASE_URL ? `On, with ${p.AI_MODEL ?? 'the default model'}` : 'Off on this hub'],
      ['Time zone', `${p.TIME_ZONE}: days, months, and schedules count in it`],
      ['Nightly review', reviewRule(p, now)],
      ['Who signs in', p.SIGN_IN_GROUPS.length ? p.SIGN_IN_GROUPS.join(', ') : 'Anyone the identity provider signs in'],
    ],
  };
}
