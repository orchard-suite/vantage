/**
 * A team workspace's owner, handed to another person. The owner and Platform
 * admins set its rules (isWorkspaceOwner), so the owner is always someone
 * who can use them: a person who has signed in here and is not disabled.
 * An address nobody holds yet is refused, never held as a promise like a
 * member invite: an owner who has not arrived could rule nothing, and a
 * mistyped address would strand the workspace. The old owner keeps it as
 * a hand-set author, which the scope tree never takes back; the new
 * owner's grant becomes author, so the Members table shows one row for
 * them, marked as the owner.
 */
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { isWorkspaceOwner, requireWorkspace } from './authz.ts';
import { audit } from './audit.ts';
import { holdersOf } from './auth/people.ts';
import { normalAddress } from './auth/address.ts';
import { randomId } from './crypto.ts';
import { badRequest, forbidden } from './http.ts';
import type { Db } from './db/db.ts';
import { alone } from './areas/area.ts';

export interface OwnerChange {
  readonly slug: string;
  /** The new owner's address, as the call named them. */
  readonly owner: string;
  /** The person who owned it before, by email, when they had one. */
  readonly from: string | null;
  readonly changed: boolean;
}

async function emailOf(db: Db, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const rows = await db.query<{ email: string | null }>('select email from users where id = $1', [userId]);
  return rows[0]?.email ?? null;
}

/** Makes `address` the owner of a team workspace: its owner or a Platform admin only. */
export async function transferOwner(ctx: AppContext, p: Principal, by: string, slug: string, address: string): Promise<OwnerChange> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer', { over: 'membership' });
  if (!isWorkspaceOwner(p, ws)) throw forbidden('only the workspace owner and Platform admins hand a workspace to a new owner');
  if (ws.kind === 'personal') throw badRequest('a personal space stays with its person; make a team workspace to hand one over');
  alone(ws);
  const owner = normalAddress(address);
  if (!owner) throw badRequest(`${address} is not an email address`);
  const holder = (await holdersOf(ctx.db, p.orgId, [owner])).get(owner);
  if (!holder || holder.pending) throw badRequest(`${owner} has not signed in here yet. Invite them as a member, and hand the workspace over once they have signed in`);
  if (holder.disabled) throw badRequest(`${owner} is disabled here; a Platform admin turns them back on before they can own a workspace`);
  const from = await emailOf(ctx.db, ws.owner_user_id);
  if (holder.userId === ws.owner_user_id) return { slug: ws.slug, owner, from, changed: false };
  await ctx.db.transaction(async (tx) => {
    await tx.query('update workspaces set owner_user_id = $2 where id = $1', [ws.id, holder.userId]);
    // The new owner holds author by owning it; their own grant says the same, so it never reads as a second, lesser role.
    await tx.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, 'author', 'user', $4) on conflict (workspace_id, subject_kind, subject_id) do update set role = 'author'", [randomId(), p.orgId, ws.id, holder.userId]);
    // The old owner keeps the workspace as an author, set by hand so the scope tree's sync never takes it back.
    if (ws.owner_user_id) await tx.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, 'author', 'user', $4) on conflict (workspace_id, subject_kind, subject_id) do update set role = 'author', origin = 'hand', via = null", [randomId(), p.orgId, ws.id, ws.owner_user_id]);
    await audit(tx, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.owner', surface: p.surface, target: `workspace:${ws.id}`, details: { owner, from } });
  });
  ctx.log.info('workspace.owner.changed', { workspaceId: ws.id, slug: ws.slug, to: holder.userId, from: ws.owner_user_id, by });
  return { slug: ws.slug, owner, from, changed: true };
}

/** The answer an agent reads. */
export function ownerText(c: OwnerChange): string {
  if (!c.changed) return `${c.owner} already owns ${c.slug}`;
  return `${c.owner} owns ${c.slug} now${c.from ? `; ${c.from} keeps it as an author` : ''}`;
}
