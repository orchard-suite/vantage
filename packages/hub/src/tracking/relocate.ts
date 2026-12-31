/**
 * An item moves into an area of its space, or back out to the space
 * (VAN-2033). It keeps its kind, its key, its history, and its
 * links: only the workspace it sits in changes, as one event, so the one
 * workspace check decides who reads it from then on. Anyone the area
 * clears moves an item in; only its steward moves one out, saying why. Into
 * the space's Everyone area any author of the space moves one, saying why,
 * and any author brings it back.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { badRequest, notFound } from '../http.ts';
import { requireWorkspaceById, type WorkspaceRow } from '../authz.ts';
import { auditCrossing, inSession, mayGo } from '../areas/area.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { commit, type WriteAnswer } from './write.ts';

/** Moves an item into the area of its space named `area`, naming what it is (`as`, VAN-2040), or with false back out to its space. `why` is kept with the move. */
export async function relocate(ctx: AppContext, p: Principal, ref: string, area: string | false, said: { readonly why?: string | undefined; readonly as?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const why = said.why;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const space = (await maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where id = $1', [f.kind.workspace_id]))!;
  const here = (await maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where id = $1', [f.item.workspaceId]))!;
  const named = area === false ? space : await maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where area_of = $1 and lower(area_name) = lower($2) and disabled_at is null', [space.id, area.trim()]);
  if (!named) throw notFound(`area ${area} of ${space.slug}; its space's owner adds one with vantage_workspaces action area`);
  if (named.id === here.id) return { status: 'unchanged', line: `${f.item.key} already sits in ${named.slug}`, key: f.item.key };
  // The mover writes where it goes: this checks they are cleared there, and fences a marked run.
  const to = await requireWorkspaceById(ctx.db, p, named.id, 'author');
  const mover = { userId: p.userId, inSession: inSession(p), why, as: said.as };
  const exit = await mayGo(ctx.db, p.orgId, mover, { label: f.item.key }, here, to);
  if (to.kind === 'area' && to.owner_user_id !== null) throw badRequest(`${to.slug} is a person's own area; an item of ${space.slug} goes only into an area of its space`);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const answer = await commit({ ctx, p, key }, f.item.id, async () => ({
    events: [{ id: f.item.id, data: { type: 'relocated', workspaceId: to.id, from: here.id, ...(why?.trim() ? { why: why.trim() } : {}) } }],
    line: `${f.item.key} sits in ${to.slug} now${to.id === space.id ? '' : `, ${space.slug}'s ${to.area_name} area`}; its key stands`,
    key: f.item.key,
    named: (x) => namedBy(f.kind.definition, x, members),
  }));
  const actor = { orgId: p.orgId, who: p.userId, surface: p.surface };
  await auditCrossing(ctx.db, ctx.log, actor, exit, to.slug);
  return answer;
}
