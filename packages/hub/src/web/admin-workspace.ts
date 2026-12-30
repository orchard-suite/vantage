/**
 * One workspace in the admin console, at /admin/w/:slug, as a model the app
 * draws: what it holds and where the bytes go, its diagrams as a map sized
 * by bytes, who can do what in it, every diagram with its numbers (move or
 * delete each), how its work flows, what comes in through its connectors
 * and goes out through its publications, its settings, and its latest
 * versions.
 */
import type { Who } from '../auth/address.ts';
import { APPROVAL_RULE, kindLines, type KindLine } from './admin-work.ts';
import { selfOf as selfApproves } from '../api/flow.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { AdminGrant, AdminWorkspaceDetail } from './admin-data.ts';
import { flowsModel, type AdminCall, type AdminConnector, type AdminPublication, type FlowPolicy, type FlowsModel } from './admin-flows.ts';
import type { DeleteRule } from '../authz.ts';
import { plural, when } from './library.ts';
import { personSheetHref } from './admin-pane/paths.ts';
import { bytes, diskBar, diskWhole, purgePill, type DiskBar, type DiskWhole, type MapTile, type Pill } from './admin-view.ts';
import { dayOf } from '../day.ts';

import type { Can } from './admin-caps.ts';

function abilities(role: 'owner' | 'author' | 'viewer', rule: DeleteRule, starts = false): Can[] {
  if (role === 'owner') return ['yes', 'yes', 'yes', 'yes', 'yes', 'yes', 'yes'];
  if (role === 'viewer') return ['yes', 'no', 'no', 'no', 'no', 'no', 'no'];
  return ['yes', 'yes', starts ? 'yes' : 'no', 'yes', 'yes', rule === 'authors' ? 'yes' : rule === 'makers' ? 'own' : 'no', 'no'];
}

/** One row of who can do what: who it is, how they are in, and each ability in CAPS order. */
export interface AccessRow {
  readonly name: string;
  /** Who its face draws. */
  readonly who: Who;
  readonly sub: string;
  readonly href?: string;
  readonly can: readonly Can[];
}

export interface DiagramLine {
  readonly id: string;
  readonly name: string;
  readonly href: string;
  readonly sub: string;
  readonly disk: DiskBar;
  readonly bytes: string;
  readonly views: number;
  readonly score: string;
  readonly versions: number;
  readonly comments: string;
  readonly reaches: string;
  readonly changed: string;
  readonly move: string;
  readonly remove: AdminCall;
}

export interface AdminWorkspaceModel {
  readonly slug: string;
  readonly name: string;
  readonly owner: string;
  readonly sub: readonly string[];
  readonly purge?: Pill;
  /** Open and Members, while it is in service. */
  readonly live: boolean;
  readonly calls: readonly AdminCall[];
  readonly sum: string;
  readonly disk: DiskWhole;
  readonly tiles: readonly MapTile[];
  readonly access: { readonly rows: readonly AccessRow[]; readonly rule: string };
  readonly diagrams: readonly DiagramLine[];
  /** Workspaces a diagram may move to. */
  readonly targets: readonly { readonly slug: string; readonly name: string }[];
  readonly kinds: { readonly note: string; readonly lines: readonly KindLine[] };
  readonly flows: FlowsModel;
  readonly settings: readonly (readonly [string, string])[];
  readonly recent: readonly { readonly when: string; readonly name: string; readonly href: string; readonly message?: string; readonly by: string }[];
}

const RULE_WORDS: Readonly<Record<DeleteRule, string>> = { authors: 'Every author may delete any diagram.', makers: 'An author may delete the diagrams they made.', owner: 'Only the owner deletes diagrams.' };

function accessRows(d: AdminWorkspaceDetail): AccessRow[] {
  const w = d.workspace;
  const grantRow = (g: AdminGrant): AccessRow => ({
    name: g.name,
    who: g.who,
    sub: `${g.role === 'author' ? 'Author' : 'Viewer'} · ${g.kind === 'user' ? 'a person' : g.kind === 'team' ? `team, ${plural(g.people, 'person', 'people')}` : `everyone, ${plural(g.people, 'person', 'people')}`}`,
    ...(g.kind === 'user' ? { href: personSheetHref(g.subjectId) } : {}),
    can: abilities(g.role, d.deleteRule, g.starts),
  });
  return [
    ...(w.owner ? [{ name: w.owner, who: w.ownerWho ?? { name: w.owner }, sub: 'Owner', ...(w.ownerId ? { href: personSheetHref(w.ownerId) } : {}), can: abilities('owner', d.deleteRule) }] : []),
    ...d.grants.filter((g) => !(g.kind === 'user' && g.subjectId === w.ownerId)).map(grantRow),
  ];
}

export function adminWorkspaceModel(
  o: { readonly policy: FlowPolicy & { readonly GUEST_LINKS: boolean }; readonly detail: AdminWorkspaceDetail; readonly deploymentBytes: number; readonly connectors: readonly AdminConnector[]; readonly publications: readonly AdminPublication[]; readonly targets: readonly { readonly slug: string; readonly name: string }[]; readonly kinds: readonly KindRow[] },
  now = Date.now(),
): AdminWorkspaceModel {
  const dt = o.detail;
  const w = dt.workspace;
  const slug = encodeURIComponent(w.slug);
  const api = `/api/v1/admin/workspaces/${slug}`;
  const share = o.deploymentBytes ? Math.round((w.bytes / o.deploymentBytes) * 100) : 0;
  const owner = w.kind === 'area' ? (w.owner ? `Restricted area of ${w.owner}` : 'An area of a space, which clears its own people')  : w.kind === 'personal' ? `Personal space of ${w.owner ?? 'someone no longer here'}` : w.owner ? `Team space, owned by ${w.owner}` : 'Team space with no owner';
  const top = Math.max(...dt.diagrams.map((d) => d.bytes), 1);
  const s = w.settings;
  const purge = purgePill(w);
  const self = selfApproves(s);
  return {
    slug: w.slug,
    name: w.name,
    owner,
    sub: [`Made ${dayOf(w.createdAt)}`, w.changedAt ? `Changed ${when(w.changedAt, now).toLowerCase()}` : 'Nothing saved yet'],
    ...(purge ? { purge } : {}),
    live: !w.disabledAt,
    calls: [
      ...(w.disabledAt ? [{ label: 'Restore', method: 'POST', url: `${api}/restore`, tone: 'primary' }] : w.kind === 'team' ? [{ label: 'Archive', method: 'POST', url: `/api/v1/workspaces/${slug}/archive`, tone: 'ghost', confirm: `Archive ${w.name}? It is kept whole and read-only, and nobody sees it anywhere until an admin restores it here.` }] : []),
      ...(w.purgeAfter ? [] : [{ label: 'Delete', method: 'POST', url: `${api}/disable`, tone: 'ghost', confirm: `Delete ${w.name}? Nobody can open it, and it is purged after the grace period unless you restore it.` }]),
    ],
    sum: `Holds ${bytes(w.bytes)}${share ? `, ${share}% of the deployment,` : ''} in ${plural(w.diagrams, 'diagram')} with ${plural(w.views, 'view')} and ${plural(w.versions, 'version')}${w.items ? `, and ${plural(w.items, 'work item')}` : ''}. ${plural(w.reach, 'person', 'people')} can open it through ${plural(w.grants, 'grant')}.`,
    disk: diskWhole(w.disk, w.bytes),
    tiles: dt.diagrams.length > 1 ? dt.diagrams.map((d) => ({ href: `/w/${slug}/${encodeURIComponent(d.slug)}`, bytes: d.bytes, tone: 'doc', name: d.name, lines: [[bytes(d.bytes), ` · ${plural(d.views, 'view')}`], ['', plural(d.versions, 'version')]], title: `${d.name}: ${bytes(d.bytes)}, ${plural(d.views, 'view')}, ${plural(d.versions, 'version')}` })) : [],
    access: { rows: accessRows(dt), rule: RULE_WORDS[dt.deleteRule] },
    diagrams: dt.diagrams.map((d) => {
      const doc = `/api/v1/documents/${encodeURIComponent(d.id)}`;
      const extras = [d.recordings ? plural(d.recordings, 'voice walkthrough') : '', d.publications ? plural(d.publications, 'publication') : '', d.stars ? plural(d.stars, 'star') : ''].filter(Boolean).join(' · ');
      return {
        id: d.id,
        name: d.name,
        href: `/w/${slug}/${encodeURIComponent(d.slug)}`,
        sub: `${d.maker ? `Made by ${d.maker}` : 'Maker unknown'}${extras ? ` · ${extras}` : ''}`,
        disk: diskBar(d.disk, top),
        bytes: bytes(d.bytes),
        views: d.views,
        score: d.score === null ? '–' : String(d.score),
        versions: d.versions,
        comments: d.openComments ? `${d.comments}, ${d.openComments === d.comments ? 'all' : d.openComments} open` : String(d.comments),
        reaches: `${plural(w.reach, 'person', 'people')}${d.guestLinks ? ` + ${plural(d.guestLinks, 'guest link')}` : ''}`,
        changed: when(d.updatedAt, now),
        move: `${doc}/move`,
        remove: { label: 'Delete', method: 'DELETE', url: doc, tone: 'ghost', confirm: `Delete ${d.name} from ${w.name}? Its versions, comments, guest links, and publications go with it.` },
      };
    }),
    targets: o.targets.filter((t) => t.slug !== w.slug),
    kinds: { note: `${APPROVAL_RULE} ${self ? 'This space allows self approval wherever a step does.' : 'This space turns self approval off at every step.'}`, lines: kindLines(w.slug, o.kinds, self) },
    flows: flowsModel(o.connectors, o.publications, o.policy, now, false, { in: 'No connectors bring data into this space.', out: 'Nothing in this space is published out of the hub.' }),
    settings: [
      ['Who deletes a diagram', `${{ authors: 'Every author', makers: 'The person who made it', owner: 'Only the owner' }[dt.deleteRule]}, and the owner`],
      ['Guest links', !o.policy.GUEST_LINKS ? 'Off on this hub' : s['guestLinks'] === false ? 'Off in this space' : 'Allowed'],
      ['History', typeof s['retentionVersions'] === 'number' ? `Keeps the last ${s['retentionVersions']} versions of each diagram` : 'Keeps versions as the hub does by default'],
      ['Self approval', self ? 'A person may approve their own submission wherever a step allows it' : 'Off at every step'],
    ],
    recent: dt.recent.map((v) => ({ when: when(v.at, now), name: v.document, href: `/w/${slug}/${encodeURIComponent(v.documentSlug)}`, ...(v.message ? { message: v.message } : {}), by: `${v.author ?? 'someone no longer here'}, ${v.surface}` })),
  };
}
