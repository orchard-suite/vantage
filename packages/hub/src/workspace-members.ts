/**
 * A workspace's members, set in bulk (VAN-3076): one call gives each
 * person by address and each team by slug exactly the role it names, up or
 * down, and invites an address that has not signed in yet. A sign-in group
 * is named as its groups claim carries it, and grants the team that group
 * is, made now when nobody in it has signed in yet, so a later sign-in and
 * the scope tree's sync land in the same team; only a Platform admin makes a
 * group's team. A grant set
 * here is set by hand, so the scope tree's sync never changes it again
 * (VAN-2015). With `replace`, every other grant to a person or a team and
 * every other waiting invite goes, so the call sets the whole roster; the
 * owner and the organization grant stay. A filer (VAN-2027) is set the
 * same way: it files requests into the space and opens nothing else. A
 * stakeholder (VAN-3155) stands on the same roster and reads its queue and
 * its roadmap in public, and
 * a subject holds one role, so a filer row and a grant replace each other.
 * It answers the authors of the workspace, lock or not: membership is not
 * content.
 */
import { z } from 'zod';
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { audit } from './audit.ts';
import { requireWorkspace } from './authz.ts';
import { randomId } from './crypto.ts';
import { maybe, type Db } from './db/db.ts';
import { normalEmail, userByEmail } from './library/invites.ts';
import { alone } from './areas/area.ts';
import { teamForGroup } from './auth/identity.ts';
import { dropFiler, isFilerRole, refuseOwnRoster, setFiler, type Space, type SubjectKind } from './filers.ts';
import { overrides } from './roles.ts';

export const MemberSchema = z
  .object({
    who: z.string().trim().min(1).max(254).describe('A person by email, a team as team:<slug>, or a sign-in group as group:<name>, its name exactly as the groups claim carries it, granted before anyone in it signs in'),
    role: z.enum(['filer', 'stakeholder', 'viewer', 'author']).describe('filer files requests into the space and opens nothing else in it (VAN-2027); stakeholder also reads its open requests and its roadmap in the public view (VAN-3155); viewer reads it; author writes it'),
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

/** One subject at exactly this role, set by hand: a grant to a member, or a row on the filers roster (VAN-2027, VAN-3155), each taking the other's place. */
export async function setRole(tx: Db, ws: Space, kind: SubjectKind, subjectId: string, role: Member['role']): Promise<void> {
  if (isFilerRole(role)) return setFiler(tx, ws, kind, subjectId, role);
  await tx.query(
    "insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, $4, $5, $6) on conflict (workspace_id, subject_kind, subject_id) do update set role = excluded.role, origin = 'hand', via = null",
    [randomId(), ws.org_id, ws.id, role, kind, subjectId],
  );
  await dropFiler(tx, ws.id, kind, subjectId);
}

type Found = { readonly id: string } | string;

async function teamBySlug(tx: Db, orgId: string, slug: string): Promise<Found> {
  return (await maybe<{ id: string }>(tx, 'select id from teams where org_id = $1 and slug = $2', [orgId, slug])) ?? 'no such team';
}

/** The team a sign-in group is (VAN-2015): found, or made by a Platform admin before anyone in the group signs in. */
async function groupTeam(ctx: AppContext, tx: Db, p: Principal, group: string): Promise<Found> {
  if (!group) return 'no group named';
  const team = await maybe<{ id: string }>(tx, 'select id from teams where org_id = $1 and external_group = $2', [p.orgId, group]);
  if (team) return team;
  if (!overrides(p)) return 'nobody in this group has signed in yet, and only a Platform admin grants it first';
  return { id: await teamForGroup(tx, p.orgId, group, ctx.log) };
}

export async function setMembers(ctx: AppContext, p: Principal, slug: string, members: readonly Member[], replace = false): Promise<MembersAnswer> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'author', { over: 'membership' });
  alone(ws);
  return setRoster(ctx, p, ws, members, replace, ws.owner_user_id);
}

/** Sets a workspace's roster, already authorized; `keep` is the one person `replace` never takes off (its owner, or an area's steward). */
export async function setRoster(ctx: AppContext, p: Principal, ws: Space & { readonly id: string }, members: readonly Member[], replace: boolean, keep: string | null): Promise<MembersAnswer> {
  for (const m of members) refuseOwnRoster(ws, m.role);
  let granted = 0;
  let invited = 0;
  let removed = 0;
  const refused: string[] = [];
  const keepUsers: string[] = [];
  const keepTeams: string[] = [];
  const keepInvites: string[] = [];
  await ctx.db.transaction(async (tx) => {
    for (const m of members) {
      if (m.who.startsWith('team:') || m.who.startsWith('group:')) {
        const team = m.who.startsWith('team:') ? await teamBySlug(tx, p.orgId, m.who.slice(5)) : await groupTeam(ctx, tx, p, m.who.slice(6).trim());
        if (typeof team === 'string') {
          refused.push(`${m.who}: ${team}`);
          continue;
        }
        await setRole(tx, ws, 'team', team.id, m.role);
        keepTeams.push(team.id);
        granted++;
        continue;
      }
      if (!z.string().email().safeParse(m.who).success) {
        refused.push(`${m.who}: not an email, team:<slug>, or group:<name>`);
        continue;
      }
      const email = normalEmail(m.who);
      const user = await userByEmail(tx, p.orgId, email);
      if (user) {
        await setRole(tx, ws, 'user', user.id, m.role);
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
      [ws.id, keepUsers, keepTeams, keep],
    );
    const filers = await tx.query(
      "delete from filers where workspace_id = $1 and ((subject_kind = 'user' and subject_id <> all($2::text[])) or (subject_kind = 'team' and subject_id <> all($3::text[]))) returning id",
      [ws.id, keepUsers, keepTeams],
    );
    const dropped = await tx.query('delete from invites where workspace_id = $1 and accepted_at is null and email <> all($2::text[]) returning id', [ws.id, keepInvites]);
    removed = gone.length + filers.length + dropped.length;
  });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'workspace.members', surface: p.surface, target: `workspace:${ws.id}`, details: { granted, invited, removed, refused: refused.length, replace } });
  return { granted, invited, removed, refused };
}
