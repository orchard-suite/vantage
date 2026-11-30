/**
 * A workspace's members, set in bulk (VAN-3076): one call grants each
 * person by address and each team by slug its role, and invites an
 * address that has not signed in yet. With `replace`, every other grant to
 * a person or a team and every other waiting invite goes, so the call sets
 * the whole roster; the owner and the organization grant stay. It answers
 * the authors of the workspace, lock or not: membership is not content.
 */
import { z } from 'zod';
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { audit } from './audit.ts';
import { requireWorkspace } from './authz.ts';
import { randomId } from './crypto.ts';
import { maybe } from './db/db.ts';
import { grantUser, normalEmail, userByEmail } from './library/invites.ts';

export const MemberSchema = z
  .object({
    who: z.string().trim().min(1).max(254).describe('A person by email, or a team as team:<slug>'),
    role: z.enum(['viewer', 'author']),
  })
  .strict();

export const MEMBERS_MAX = 1000;

export type Member = z.output<typeof MemberSchema>;

export interface MembersAnswer {
  readonly granted: number;
  readonly invited: number;
  readonly removed: number;
  /** Each entry that named no one, with why. */
  readonly refused: readonly string[];
}

export async function setMembers(ctx: AppContext, p: Principal, slug: string, members: readonly Member[], replace = false): Promise<MembersAnswer> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'author', { over: 'membership' });
  let granted = 0;
  let invited = 0;
  let removed = 0;
  const refused: string[] = [];
  const keepUsers: string[] = [];
  const keepTeams: string[] = [];
  const keepInvites: string[] = [];
  await ctx.db.transaction(async (tx) => {
    for (const m of members) {
      if (m.who.startsWith('team:')) {
        const team = await maybe<{ id: string }>(tx, 'select id from teams where org_id = $1 and slug = $2', [p.orgId, m.who.slice(5)]);
        if (!team) {
          refused.push(`${m.who}: no such team`);
          continue;
        }
        await tx.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, $4, 'team', $5) on conflict (workspace_id, subject_kind, subject_id) do update set role = excluded.role", [randomId(), p.orgId, ws.id, m.role, team.id]);
        keepTeams.push(team.id);
        granted++;
        continue;
      }
      if (!z.string().email().safeParse(m.who).success) {
        refused.push(`${m.who}: not an email or team:<slug>`);
        continue;
      }
      const email = normalEmail(m.who);
      const user = await userByEmail(tx, p.orgId, email);
      if (user) {
        await grantUser(tx, p.orgId, ws.id, user.id, m.role);
        if (replace) await tx.query("update grants set role = $3 where workspace_id = $1 and subject_kind = 'user' and subject_id = $2", [ws.id, user.id, m.role]);
        keepUsers.push(user.id);
        granted++;
        continue;
      }
      await tx.query(
        `insert into invites (id, org_id, workspace_id, email, role, invited_by) values ($1, $2, $3, $4, $5, $6)
         on conflict (workspace_id, email) do update set role = excluded.role, accepted_at = null, invited_by = excluded.invited_by`,
        [randomId(), p.orgId, ws.id, email, m.role, p.userId.startsWith('source:') ? null : p.userId],
      );
      keepInvites.push(email);
      invited++;
    }
    if (!replace) return;
    const gone = await tx.query(
      "delete from grants where workspace_id = $1 and ((subject_kind = 'user' and subject_id <> all($2::text[]) and subject_id is distinct from $4) or (subject_kind = 'team' and subject_id <> all($3::text[]))) returning id",
      [ws.id, keepUsers, keepTeams, ws.owner_user_id],
    );
    const dropped = await tx.query('delete from invites where workspace_id = $1 and accepted_at is null and email <> all($2::text[]) returning id', [ws.id, keepInvites]);
    removed = gone.length + dropped.length;
  });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'workspace.members', surface: p.surface, target: `workspace:${ws.id}`, details: { granted, invited, removed, refused: refused.length, replace } });
  return { granted, invited, removed, refused };
}
