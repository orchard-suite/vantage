/** Every connector and publication of the organization, each with the space it is in, whether it may run, and whether its space is out of service. */
import type { AppContext } from '../context.ts';
import { hubPolicy } from '../hub-settings.ts';
import { blockedReason, orgPublications } from '../publishing/repo.ts';
import { connectorBlocked, orgConnectors } from '../sources/repo.ts';
import type { AdminConnector, AdminPublication } from './admin-flows.ts';
import { deploymentsBySource } from './admin-work.ts';

export async function edges(ctx: AppContext, orgId: string, off: ReadonlySet<string>): Promise<{ connectors: AdminConnector[]; publications: AdminPublication[] }> {
  const [pubs, conns, read, pol] = await Promise.all([orgPublications(ctx.db, orgId), orgConnectors(ctx.db, orgId), deploymentsBySource(ctx.db, orgId), hubPolicy(ctx, orgId)]);
  return {
    publications: pubs.map((r) => ({ row: r, workspaceSlug: r.workspace_slug, workspaceName: r.workspace_name, sourceName: r.source_name, createdByName: r.created_by_name, blocked: blockedReason(r, pol.PUBLICATION_APPROVAL), workspaceOff: off.has(r.workspace_id) })),
    connectors: conns.map((r) => ({ row: r, workspaceSlug: r.workspace_slug, workspaceName: r.workspace_name, createdByName: r.created_by_name, blocked: connectorBlocked(r, pol.CONNECTOR_APPROVAL), workspaceOff: off.has(r.workspace_id), deployments: read.get(r.id) })),
  };
}
