/**
 * A workspace is in service until it is archived or deleted (VAN-3077).
 * Both set `disabled_at`; a deleted one also has a purge date. Out of
 * service is out of reach: no list, read, answer, notice, job, guest link,
 * publication, or connector touches its content, for anyone, admins too.
 * Only the admin console sees it, to restore or delete it.
 *
 * The reader's own workspace list (`listWorkspaces` in authz.ts) already
 * leaves such workspaces out. Every other query that reaches a workspace's
 * content some other way (by key, by id, by owner, by kind, across the
 * organization) narrows with one of these, so the rule has one home.
 */
export type WorkspaceStatus = 'active' | 'archived' | 'deleting';

/** Where a workspace stands: in service, archived (kept with no purge date), or deleted and waiting for its purge. */
export function workspaceStatus(ws: { readonly disabled_at: Date | null; readonly purge_after: Date | null }): WorkspaceStatus {
  if (!ws.disabled_at) return 'active';
  return ws.purge_after ? 'deleting' : 'archived';
}

/** The condition on a `workspaces` row (by its alias) that it is in service. */
export function liveWorkspace(alias: string): string {
  return `${alias}.disabled_at is null`;
}

/** The condition that the workspace a column names is in service, for a query that does not join `workspaces` itself. */
export function inService(workspaceIdColumn: string): string {
  return `exists (select 1 from workspaces live_ws where live_ws.id = ${workspaceIdColumn} and live_ws.disabled_at is null)`;
}

/**
 * The condition that a thing in the workspace a column names opens to a person named on it, or to its
 * owner, from outside the workspace (VAN-2008, VAN-3073): the workspace is in service, and it is no area
 * that protects what it holds. Only the people an area clears read inside it (VAN-2025, VAN-2033).
 */
export function openToNamed(workspaceIdColumn: string): string {
  return `exists (select 1 from workspaces live_ws where live_ws.id = ${workspaceIdColumn} and live_ws.disabled_at is null and not (live_ws.area_of is not null and live_ws.level = 'restricted'))`;
}
