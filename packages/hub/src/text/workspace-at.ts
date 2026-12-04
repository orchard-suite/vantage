/**
 * The workspace an address names: a slug, or `~` for the caller's own
 * personal space. A small module of its own, so a tracker read or a scope
 * write reaches it without the whole text space.
 */
import type { AppContext } from '../context.ts';
import type { Principal, Role } from '../auth/principal.ts';
import { memberWorkspaces, requireWorkspace, type AccessibleWorkspace, type RoleCheck } from '../authz.ts';
import { HttpError } from '../http.ts';

/** The person's own workspace, in an address. */
export const PERSONAL = '~';

/** The caller's own personal workspace, at the role asked. */
export async function personalWorkspace(ctx: AppContext, p: Principal, role: Role, o: RoleCheck = {}): Promise<AccessibleWorkspace> {
  const mine = (await memberWorkspaces(ctx.db, p)).find((w) => w.kind === 'personal' && w.owner_user_id === p.userId);
  if (!mine) throw new HttpError(404, 'you have no personal workspace; name the workspace (vantage_outline lists them)');
  return requireWorkspace(ctx.db, p, mine.slug, role, o);
}

/** The workspace a slug names, or the caller's personal one for `~`, at the role asked. */
export async function workspaceAt(ctx: AppContext, p: Principal, slug: string, role: Role, o: RoleCheck = {}): Promise<AccessibleWorkspace> {
  return slug === PERSONAL ? personalWorkspace(ctx, p, role, o) : requireWorkspace(ctx.db, p, slug, role, o);
}
