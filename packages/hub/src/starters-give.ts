/**
 * Giving a person or a team the right to start builders in a space, and
 * taking it back (VAN-2045). Only its owner, an area's steward, or a
 * Platform admin does either, and only an author of the space by name
 * holds it. What is started and what waits is looked at again at once.
 */
import type { AppContext } from './context.ts';
import type { Db } from './db/db.ts';
import { maybe } from './db/db.ts';
import type { Principal } from './auth/principal.ts';
import { requireWorkspace } from './authz.ts';
import { audit } from './audit.ts';
import { normalAddress } from './auth/address.ts';
import { holdersOf } from './auth/people.ts';
import { badRequest, forbidden } from './http.ts';
import { givesStarts } from './starters.ts';
import { queueGoNet } from './tracking/go-queue.ts';

/** The most people and teams one change names. */
export const STARTERS_MAX = 50;

export interface StartersChange {
  readonly slug: string;
  /** Everyone who may start builders there now, its owner first, by name. */
  readonly starters: readonly string[];
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/** A subject a change names: a person by address, or a team as team:<slug>. */
async function subjectOf(tx: Db, orgId: string, ref: string): Promise<{ readonly kind: 'user' | 'team'; readonly id: string }> {
  if (ref.startsWith('team:')) {
    const team = await maybe<{ id: string }>(tx, 'select id from teams where org_id = $1 and slug = $2', [orgId, ref.slice(5)]);
    if (!team) throw badRequest(`${ref}: no such team`);
    return { kind: 'team', id: team.id };
  }
  const address = normalAddress(ref);
  if (!address) throw badRequest(`${ref} is not an email address or team:<slug>`);
  const held = (await holdersOf(tx, orgId, [address])).get(address);
  if (!held) throw badRequest(`${ref} has not signed in here yet; make them an author of the space first`);
  return { kind: 'user', id: held.userId };
}

/** Gives or takes back the right to start builders in a space, by address or team: its owner or a Platform admin only. Only an author by name holds it. Work that waited for it, and work that loses it, is looked at again at once. */
export async function setStarters(ctx: AppContext, p: Principal, by: string, slug: string, input: { readonly add?: readonly string[] | undefined; readonly remove?: readonly string[] | undefined }): Promise<StartersChange> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer', { over: 'membership' });
  if (!givesStarts(p, ws)) throw forbidden(`only the owner of ${ws.slug} and Platform admins say who starts builders there`);
  const add = [...new Set(input.add ?? [])];
  const remove = [...new Set(input.remove ?? [])];
  if (!add.length && !remove.length) throw badRequest('name who may start builders, or who no longer may: a person by email, or team:<slug>');
  const added: string[] = [];
  const removed: string[] = [];
  await ctx.db.transaction(async (tx) => {
    for (const [refs, starts, done] of [[remove, false, removed], [add, true, added]] as const) {
      for (const ref of refs) {
        const s = await subjectOf(tx, p.orgId, ref);
        if (s.id === ws.owner_user_id || s.id === ws.steward_user_id) {
          if (starts) continue;
          throw badRequest(`${ref} owns ${ws.slug} and starts builders there while they own it; hand the space to a new owner first`);
        }
        const g = await maybe<{ role: string; starts: boolean }>(tx, 'select role, starts from grants where workspace_id = $1 and subject_kind = $2 and subject_id = $3 for update', [ws.id, s.kind, s.id]);
        if (starts && g?.role !== 'author') throw badRequest(`${ref} is not an author of ${ws.slug} by name; only someone who writes the space may start builders in it. Make them an author first`);
        if (!g || g.starts === starts) continue;
        await tx.query('update grants set starts = $4 where workspace_id = $1 and subject_kind = $2 and subject_id = $3', [ws.id, s.kind, s.id, starts]);
        done.push(ref);
      }
    }
    if (!added.length && !removed.length) return;
    await audit(tx, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.starters', surface: p.surface, target: `workspace:${ws.id}`, details: { added, removed } });
    await queueGoNet(tx, p.orgId);
  });
  return { slug: ws.slug, starters: await startersIn(ctx.db, ws.id), added, removed };
}

/** Everyone a space lets start builders by name, its owner first; none when only Platform admins may. */
export async function startersIn(db: Db, workspaceId: string): Promise<string[]> {
  const rows = await db.query<{ name: string }>(
    `select name from (
       select 0 as place, coalesce(u.display_name, u.email, u.subject) as name from workspaces w join users u on u.id in (w.owner_user_id, w.steward_user_id) where w.id = $1 and u.disabled_at is null
       union all select 1, coalesce(u.display_name, u.email, u.subject) from grants g join users u on u.id = g.subject_id where g.workspace_id = $1 and g.starts and g.subject_kind = 'user' and u.disabled_at is null
       union all select 2, t.name from grants g join teams t on t.id = g.subject_id where g.workspace_id = $1 and g.starts and g.subject_kind = 'team') x order by place, name`,
    [workspaceId],
  );
  return rows.map((r) => r.name);
}

/** The answer an agent reads. */
export function startersText(c: StartersChange): string {
  const did = [c.added.length ? `${c.added.join(', ')} may start builders now` : '', c.removed.length ? `${c.removed.join(', ')} may no longer; what they started that no builder is on waits for a yes` : ''].filter(Boolean).join('; ');
  return `${c.slug}: ${did || 'no change'}. Who may start builders there: ${c.starters.join(', ') || 'Platform admins only'}`;
}
