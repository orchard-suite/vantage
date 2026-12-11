/**
 * The connectors and publications that wait for an admin's approval
 * (VAN-2028), as the Desk's Approve lane shows them to every Platform admin.
 * One waits only where the hub requires the approval: elsewhere a pending
 * one runs, and nothing waits on anyone.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { inService } from '../in-service.ts';
import { hubPolicy } from '../hub-settings.ts';
import { can } from '../roles.ts';

export type GateKind = 'connector' | 'publication';

export interface Gate {
  readonly kind: GateKind;
  readonly id: string;
  readonly name: string;
  /** What it is: a connector's kind (git), or a publication's target. */
  readonly what: string;
  readonly workspace: string;
  readonly workspaceName: string;
  /** Who changed it last, or who added it when nobody changed it since. */
  readonly by: string | null;
  /** When it last changed, as an ISO instant. */
  readonly at: string;
}

/** The row id the Desk gives a waiting connector or publication. */
export const gateId = (g: Pick<Gate, 'kind' | 'id'>): string => `gate:${g.kind}:${g.id}`;

/** The admin act that approves or stops it. */
export const gateApi = (g: Pick<Gate, 'kind' | 'id'>, act: 'approve' | 'stop'): string => `/api/v1/admin/${g.kind}s/${encodeURIComponent(g.id)}/${act}`;

/** Where an admin sees every connector and publication. */
export const GATES_HREF = '/admin/connectors';

interface GateRow {
  readonly kind: GateKind;
  readonly id: string;
  readonly name: string;
  readonly what: string;
  readonly workspace: string;
  readonly workspace_name: string;
  readonly by: string | null;
  readonly at: Date;
}

const part = (table: 'sources' | 'publications', kind: GateKind, what: string): string =>
  `select '${kind}' as kind, t.id, t.name, ${what} as what, w.slug as workspace, w.name as workspace_name, coalesce(u.display_name, u.email, u.subject) as by, t.updated_at as at
     from ${table} t join workspaces w on w.id = t.workspace_id left join users u on u.id = coalesce(t.changed_by, t.created_by)
    where t.org_id = $1 and t.approval = 'pending' and ${inService('t.workspace_id')}`;

/** What waits on the approval of whoever acts in Connectors and drift (VAN-2034), the longest waiting first; nothing for anyone else. */
export async function waitingGates(ctx: Pick<AppContext, 'dbRead' | 'config'>, p: Pick<Principal, 'system' | 'viewAs' | 'orgId'>): Promise<Gate[]> {
  if (!can(p, 'connectors', 'act')) return [];
  const pol = await hubPolicy({ db: ctx.dbRead, config: ctx.config }, p.orgId);
  const parts = [...(pol.CONNECTOR_APPROVAL ? [part('sources', 'connector', 't.connector')] : []), ...(pol.PUBLICATION_APPROVAL ? [part('publications', 'publication', 't.target')] : [])];
  if (!parts.length) return [];
  const rows = await ctx.dbRead.query<GateRow>(`${parts.join(' union all ')} order by at`, [p.orgId]);
  return rows.map((r) => ({ kind: r.kind, id: r.id, name: r.name, what: r.what, workspace: r.workspace, workspaceName: r.workspace_name, by: r.by, at: r.at.toISOString() }));
}
