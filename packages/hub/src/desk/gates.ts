/**
 * What the hub holds until an admin says yes, as the Desk's Approve lane
 * shows it to every admin who may: a connector or a publication (VAN-2028),
 * and a new version of an agent or of everyone's tools (VAN-5048 point 5).
 * A connector or a publication waits where the hub requires the approval,
 * and a held one (one that carries a key, or that the hub's own pool runs)
 * waits everywhere; elsewhere a pending one runs, and nothing waits.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { inService } from '../in-service.ts';
import { hubPolicy } from '../hub-settings.ts';
import { publicationMark } from '../publishing/repo.ts';
import { can } from '../roles.ts';
import { connectorMark } from '../sources/repo.ts';
import { waitingReleases, type Release } from '../templates/releases.ts';
import { runsAgents } from '../templates/store.ts';
import { sproutHref } from '../web/sprout-paths.ts';
import type { Act } from './stage.ts';

type FlowKind = 'connector' | 'publication';

/** A connector or a publication that waits. */
export interface FlowGate {
  readonly kind: FlowKind;
  readonly id: string;
  readonly name: string;
  /** What it is: a connector's kind (git), or a publication's target. */
  readonly what: string;
  /** Its settings, as a yes needs to read them: where it goes, and the secret it names, never a value. */
  readonly settings: string;
  /** Says exactly what the card shows, so a changed one is never approved unread. */
  readonly mark: string;
  readonly workspace: string;
  readonly workspaceName: string;
  /** Who changed it last, or who added it when nobody changed it since. */
  readonly by: string | null;
  /** When it last changed, as an ISO instant. */
  readonly at: string;
}

export type Gate = FlowGate | Release;

export const isRelease = (g: Gate): g is Release => g.kind === 'agent' || g.kind === 'tools';

/** The row id the Desk gives what waits; a newer version is a new ask. */
export const gateId = (g: Gate): string => (isRelease(g) ? `gate:${g.kind}:${g.name}@${g.version}` : `gate:${g.kind}:${g.id}`);

/** Where an admin sees everything of its kind. */
export const gateHref = (g: Gate): string => (isRelease(g) ? sproutHref(g.kind === 'agent' ? 'agents' : 'apps') : '/admin/connectors');

/** What a gate's card shows under its question: its facts, what holds until the yes, and the page that lists its kind. */
export interface GateFace {
  readonly facts: readonly (readonly [string, string])[];
  readonly says: string;
  readonly see: string;
}

export function gateFace(g: Gate): GateFace {
  if (!isRelease(g)) {
    const reads = g.kind === 'connector';
    return {
      facts: [[reads ? 'Reads' : 'Sends to', g.what], ...(g.settings ? [['With', g.settings] as const] : []), ['Space', g.workspaceName], ...(g.by ? [['Changed by', g.by] as const] : [])],
      says: reads ? 'Until an admin approves it, it reads nothing and its pushes are refused.' : 'Until an admin approves it, it never runs.',
      see: 'See every connector and publication',
    };
  }
  const agent = g.kind === 'agent';
  return {
    facts: [['New version', String(g.version)], ['In use now', g.was === null ? 'None' : String(g.was)], ...g.reach.map((r) => [r.label, r.was === undefined ? r.now : `${r.now} (now: ${r.was})`] as const)],
    says: g.was !== null ? `Version ${g.was} keeps running until you say yes.` : agent ? 'Only an admin can use it until you say yes.' : 'Nobody has these tools until you say yes.',
    see: agent ? 'See every agent' : 'See every app and tool',
  };
}

/** What an admin does with it on its card. A release names the copy the card shows, so a newer one is never approved unread. */
export function gateActs(g: Gate): Act[] {
  if (!isRelease(g)) {
    const api = (act: 'approve' | 'stop'): string => `/api/v1/admin/${g.kind}s/${encodeURIComponent(g.id)}/${act}`;
    return [
      { label: 'Approve', key: 'a', icon: 'check', method: 'POST', api: api('approve'), body: { mark: g.mark }, primary: true, result: 'it starts running' },
      { label: 'Stop it', key: 'd', icon: 'close', method: 'POST', api: api('stop'), body: {}, result: 'it stays off' },
    ];
  }
  const read = { version: g.version, mark: g.mark };
  const name = encodeURIComponent(g.name);
  const pilot: Act = { label: 'Try on the pilot', icon: 'enter', method: 'POST', api: '/api/v1/admin/sprout/trials', body: { kind: g.kind, name: g.name, ...read }, result: 'only the pilot gets it' };
  // Everyone's tools go to the pilot first where there is one, as on Apps and tools.
  if (g.kind === 'tools') return g.pilot ? [{ ...pilot, key: 'a', primary: true }] : [{ label: 'Give it to everyone', key: 'a', icon: 'check', method: 'PUT', api: `/api/v1/switches/${name}`, body: { on: true, version: g.version }, primary: true, result: 'everyone gets it' }];
  return [{ label: 'Approve', key: 'a', icon: 'check', method: 'POST', api: `/api/v1/admin/sprout/agents/${name}/give`, body: read, primary: true, result: 'everyone who may use it gets it' }, ...(g.pilot ? [pilot] : [])];
}

/** A flow's settings in one line a person reads: each by its name, cut where they run on. */
function settingsLine(config: Record<string, unknown>): string {
  const line = Object.entries(config).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ');
  return line.length > 400 ? `${line.slice(0, 400)} ...` : line;
}

interface GateRow {
  readonly kind: FlowKind;
  readonly id: string;
  readonly name: string;
  readonly what: string;
  readonly config: Record<string, unknown>;
  readonly mark: string;
  readonly workspace: string;
  readonly workspace_name: string;
  readonly by: string | null;
  readonly at: Date;
}

const part = (table: 'sources' | 'publications', kind: FlowKind, what: string, mark: string, required: boolean): string =>
  `select '${kind}' as kind, t.id, t.name, ${what} as what, t.config, ${mark} as mark, w.slug as workspace, w.name as workspace_name, coalesce(u.display_name, u.email, u.subject) as by, t.updated_at as at
     from ${table} t join workspaces w on w.id = t.workspace_id left join users u on u.id = coalesce(t.changed_by, t.created_by)
    where t.org_id = $1 and t.approval = 'pending'${required ? '' : ' and t.held'} and ${inService('t.workspace_id')}`;

/** The connectors and publications that wait for an approval the hub requires, the longest waiting first. */
export async function waitingFlows(ctx: Pick<AppContext, 'dbRead' | 'config'>, orgId: string): Promise<FlowGate[]> {
  const pol = await hubPolicy({ db: ctx.dbRead, config: ctx.config }, orgId);
  const parts = [part('sources', 'connector', 't.connector', connectorMark('t'), pol.CONNECTOR_APPROVAL), part('publications', 'publication', 't.target', publicationMark('t'), pol.PUBLICATION_APPROVAL)];
  const rows = await ctx.dbRead.query<GateRow>(`${parts.join(' union all ')} order by at`, [orgId]);
  return rows.map((r) => ({ kind: r.kind, id: r.id, name: r.name, what: r.what, settings: settingsLine(r.config), mark: r.mark, workspace: r.workspace, workspaceName: r.workspace_name, by: r.by, at: r.at.toISOString() }));
}

/** What waits on the reader's yes, each kind for whoever may say it (VAN-2034); nothing for anyone else. */
export async function waitingGates(ctx: Pick<AppContext, 'dbRead' | 'config'>, p: Pick<Principal, 'system' | 'viewAs' | 'orgId'>): Promise<Gate[]> {
  const [flows, releases] = await Promise.all([can(p, 'connectors', 'act') ? waitingFlows(ctx, p.orgId) : [], can(p, 'sprout', 'act') && runsAgents(p) ? waitingReleases(ctx.dbRead, p.orgId) : []]);
  return [...flows, ...releases];
}
