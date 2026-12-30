/**
 * What crosses the hub's edge, as the admin console lists it: connectors that
 * bring data into a workspace and publications that send its pictures out.
 * Each line says where it is set up, what it reads or where it writes, how its
 * last run went, and whether it may run, with approve and stop beside it.
 */
import type { Config } from '../config.ts';
import type { Approval, PublicationRow } from '../publishing/repo.ts';
import type { SourceRow } from '../sources/repo.ts';
import type { Pill } from './admin-view.ts';
import { plural, when } from './library.ts';
import { deploymentsText, type ReadDeployments } from './admin-work.ts';

export interface AdminConnector {
  readonly row: SourceRow;
  readonly workspaceSlug: string;
  readonly workspaceName: string;
  readonly createdByName: string | null;
  readonly blocked: string | undefined;
  /** Its workspace is disabled: nothing in it runs, so there is nothing to approve. */
  readonly workspaceOff: boolean;
  /** The catalog deployments it read for delivery paths (VAN-3059). */
  readonly deployments?: ReadDeployments | undefined;
}

export interface AdminPublication {
  readonly row: PublicationRow;
  readonly workspaceSlug: string;
  readonly workspaceName: string;
  /** What it sends: a document's name, or a bundle's site. */
  readonly sourceName: string;
  readonly createdByName: string | null;
  readonly blocked: string | undefined;
  readonly workspaceOff: boolean;
}

export type FlowPolicy = Pick<Config, 'PUBLICATION_APPROVAL' | 'CONNECTOR_APPROVAL'>;

/** One admin API call a button sends, after the reader says yes to `confirm` when it has one. */
export interface AdminCall {
  readonly label: string;
  readonly method: string;
  readonly url: string;
  readonly body?: Readonly<Record<string, unknown>>;
  readonly tone?: string;
  readonly confirm?: string;
}

/** One connector or publication, as its line reads. */
export interface FlowLine {
  readonly id: string;
  readonly name: string;
  /** The system it reads or writes, for its badge. */
  readonly system: string;
  /** What it is: a connector's kind, or what a publication sends and where. */
  readonly what: string;
  /** The workspace it belongs to, when the list spans several. */
  readonly where?: { readonly name: string; readonly href: string; readonly word: 'into' | 'from' };
  /** Further lines: what it reads, how often it runs, what it read of deployments. */
  readonly lines: readonly string[];
  readonly last: { readonly failed: boolean; readonly text: string };
  /** Who set it up and how it signs in, as the line ends. */
  readonly tail: string;
  /** Its settings, by name; they name secrets and never hold them. */
  readonly settings: readonly (readonly [string, string])[];
  readonly pill: Pill;
  /** Approve and stop, or none when its workspace is out of service. */
  readonly acts: readonly AdminCall[] | 'off';
}

/** Connectors in and publications out, each with what waits and its own empty line. */
export interface FlowsModel {
  readonly in: { readonly lines: readonly FlowLine[]; readonly waiting: number; readonly note: string; readonly none: string };
  readonly out: { readonly lines: readonly FlowLine[]; readonly waiting: number; readonly note: string; readonly none: string };
}

const STATE: Record<Approval, Pill> = {
  pending: { text: 'Waits for you', tone: 'warn' },
  approved: { text: 'Approved', tone: 'ok' },
  stopped: { text: 'Stopped', tone: 'bad' },
};

function triggerText(t: PublicationRow['trigger']): string {
  if (t.kind === 'on-save') return 'on every new version';
  if (t.kind === 'schedule') return `on a schedule, ${t.cron}`;
  return 'when an author asks';
}

/** A setting's value as text: lists joined, objects as JSON. Settings name secrets and never hold them. */
function value(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.join(', ');
  return JSON.stringify(v);
}

const settingsOf = (config: Record<string, unknown>): [string, string][] => Object.entries(config).map(([k, v]) => [k, value(v)]);

/** Names a person reads before ids: an Azure connector's subscription names, else the settings' first values. */
function reads(s: SourceRow): string {
  const names = s.config['subscriptionNames'];
  if (names && typeof names === 'object') return Object.values(names as Record<string, unknown>).map(String).join(', ');
  for (const key of ['subscriptions', 'url', 'baseUrl', 'endpoint', 'hub', 'cluster', 'path']) if (s.config[key] !== undefined) return value(s.config[key]);
  return '';
}

function pill(approval: Approval, required: boolean, blocked: string | undefined, free: string): Pill {
  const p = approval === 'pending' && !required ? { text: free } : STATE[approval];
  return blocked ? { ...p, title: blocked } : p;
}

function acts(base: string, approval: Approval, again: string, off: boolean, mark: string): readonly AdminCall[] | 'off' {
  if (off) return 'off';
  return [...(approval !== 'approved' ? [{ label: approval === 'stopped' ? again : 'Approve', method: 'POST', url: `${base}/approve`, body: { mark }, tone: 'primary' }] : []), ...(approval !== 'stopped' ? [{ label: 'Stop', method: 'POST', url: `${base}/stop` }] : [])];
}

const adminWs = (slug: string): string => `/admin/w/${encodeURIComponent(slug)}`;

/** Whether a connector in service waits for an admin's yes. */
export const connectorWaits = (c: AdminConnector, policy: FlowPolicy): boolean => !c.workspaceOff && c.row.approval === 'pending' && (policy.CONNECTOR_APPROVAL || c.row.held);

/** Whether a publication in service waits for an admin's yes. */
export const publicationWaits = (p: AdminPublication, policy: FlowPolicy): boolean => !p.workspaceOff && p.row.approval === 'pending' && (policy.PUBLICATION_APPROVAL || p.row.held);

export const publicationsNote = (policy: FlowPolicy): string =>
  `Publications send a diagram's pictures to a place outside the hub. ${policy.PUBLICATION_APPROVAL ? 'A new or changed one runs only once you approve it.' : 'One that carries a key runs only once you approve it; the rest run without approval here.'}`;

/** One connector; `where` names its workspace when the list spans several. */
export function connectorLine(c: AdminConnector, policy: FlowPolicy, now: number, where = true): FlowLine {
  const s = c.row;
  const read = reads(s);
  const counts = s.last_run?.counts;
  return {
    id: s.id,
    name: s.name,
    system: s.connector,
    what: s.connector,
    ...(where ? { where: { name: c.workspaceName, href: adminWs(c.workspaceSlug), word: 'into' as const } } : {}),
    lines: [...(read ? [`Reads ${read}`] : []), ...(c.deployments ? [deploymentsText(c.deployments, now)] : [])],
    last: s.last_run ? { failed: s.last_run.status === 'failed', text: `${s.last_run.status === 'failed' ? 'Failed' : 'Sent'} ${when(new Date(s.last_run.at), now).toLowerCase()}${counts && s.last_run.status !== 'failed' ? `: ${plural(counts.entities, 'thing')}, ${plural(counts.relations, 'link')}` : ''}` } : { failed: false, text: 'Never sent' },
    tail: `Signs in as ${s.client_id}, ${c.createdByName ? `added by ${c.createdByName}` : 'added by someone no longer here'}.${s.enabled ? '' : ' Paused by its authors.'}`,
    settings: settingsOf(s.config),
    pill: pill(s.approval, policy.CONNECTOR_APPROVAL || s.held, c.blocked, 'Sends freely'),
    acts: acts(`/api/v1/admin/connectors/${encodeURIComponent(s.id)}`, s.approval, 'Let it send', c.workspaceOff, s.mark),
  };
}

export function publicationLine(p: AdminPublication, policy: FlowPolicy, now: number, where = true): FlowLine {
  const r = p.row;
  return {
    id: r.id,
    name: r.name,
    system: r.target,
    what: p.sourceName,
    ...(where ? { where: { name: p.workspaceName, href: adminWs(p.workspaceSlug), word: 'from' as const } } : {}),
    lines: [`As ${r.formats.join(', ').toUpperCase()} to ${r.target}, for ${r.audience}`, `Runs ${triggerText(r.trigger)}.`],
    last: r.last_run ? { failed: r.last_run.status !== 'ok', text: `${r.last_run.status === 'ok' ? 'Ran' : 'Failed'} ${when(new Date(r.last_run.at), now).toLowerCase()}, ${plural(r.last_run.written, 'file')} written` } : { failed: false, text: 'Never ran' },
    tail: `${p.createdByName ? `Set up by ${p.createdByName}` : 'Set up before the hub kept who'}.${r.enabled ? '' : ' Paused by its authors.'}`,
    settings: settingsOf(r.config),
    pill: pill(r.approval, policy.PUBLICATION_APPROVAL || r.held, p.blocked, 'Runs freely'),
    acts: acts(`/api/v1/admin/publications/${encodeURIComponent(r.id)}`, r.approval, 'Let it run', p.workspaceOff, r.mark),
  };
}

/** Connectors in and publications out, side by side, each with its own empty line. */
export function flowsModel(conns: readonly AdminConnector[], pubs: readonly AdminPublication[], policy: FlowPolicy, now: number, where: boolean, empty: { readonly in: string; readonly out: string }): FlowsModel {
  return {
    in: {
      lines: conns.map((c) => connectorLine(c, policy, now, where)),
      waiting: conns.filter((c) => connectorWaits(c, policy)).length,
      note: `Connectors read a system outside the hub and send what they find to one space. ${policy.CONNECTOR_APPROVAL ? 'A new or changed one sends only once you approve it.' : 'One the hub runs itself sends only once you approve it; the rest send without approval here.'}`,
      none: empty.in,
    },
    out: {
      lines: pubs.map((p) => publicationLine(p, policy, now, where)),
      waiting: pubs.filter((p) => publicationWaits(p, policy)).length,
      note: publicationsNote(policy),
      none: empty.out,
    },
  };
}
