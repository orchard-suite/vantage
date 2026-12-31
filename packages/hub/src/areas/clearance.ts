/**
 * Who a fold clears for each area it fills (VAN-2033 point 9). People and
 * teams the twin cleared by hand carry over, waiting invites with them. A
 * grant the scope tree made never does: it names whoever the tree says the
 * twin was for, a whole team, and an area exists to keep most of them out.
 * A grant to the whole organization stays behind for the same reason. When
 * the fold names who an area clears, that list stands in place of what
 * would carry.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { WorkspaceRow } from '../authz.ts';
import { teamForGroup } from '../auth/identity.ts';
import { randomId } from '../crypto.ts';
import { badRequest } from '../http.ts';
import { normalEmail, userByEmail } from '../library/invites.ts';
import { MEMBERS_MAX, MemberSchema, setRole } from '../workspace-members.ts';

/** Who one area clears, as a fold names them. */
export const ClearsSchema = z
  .array(
    z
      .object({
        area: z.string().min(1).max(40).describe('An area the fold fills, by its name'),
        members: z.array(MemberSchema.extend({ role: z.enum(['viewer', 'author']) })).max(MEMBERS_MAX).describe('The people and teams it clears; [] clears its steward alone'),
      })
      .strict(),
  )
  .max(20);

export type Clears = z.output<typeof ClearsSchema>;

type Role = 'viewer' | 'author';

/** One subject an area clears: a person or team on the hub, a sign-in group nobody has signed in from yet, or an address that waits as an invite. */
export interface Cleared {
  readonly kind: 'user' | 'team' | 'group' | 'invite';
  /** The user's or team's id, the group's name, or the address. */
  readonly id: string;
  readonly role: Role;
  readonly label: string;
}

const same = (a: Cleared, b: Cleared): boolean => a.kind === b.kind && a.id === b.id;

/** Each subject once, at the higher of the roles it was given. */
export function joined(list: readonly Cleared[]): Cleared[] {
  const out: Cleared[] = [];
  for (const c of list) {
    const at = out.findIndex((o) => same(o, c));
    if (at < 0) out.push(c);
    else if (c.role === 'author') out[at] = { ...out[at]!, role: 'author' };
  }
  return out;
}

export const clearedLine = (list: readonly Cleared[]): string => list.map((c) => `${c.label} (${c.role}${c.kind === 'invite' ? ', invited' : ''})`).join(', ') || 'nobody';

/** Who a space clears by hand, its waiting invites with them, and the grants that never carry into an area. */
export async function clearedIn(db: Db, workspaceId: string): Promise<{ hand: Cleared[]; left: string[] }> {
  const rows = await db.query<{ kind: 'user' | 'team' | 'org'; id: string; role: Role; label: string; origin: 'hand' | 'tree' }>(
    `select g.subject_kind as kind, g.subject_id as id, g.role, g.origin,
            case g.subject_kind when 'user' then coalesce(u.email, u.display_name, g.subject_id) when 'team' then 'team ' || coalesce(t.name, g.subject_id) else 'the whole organization' end as label
       from grants g
       left join users u on g.subject_kind = 'user' and u.id = g.subject_id
       left join teams t on g.subject_kind = 'team' and t.id = g.subject_id
      where g.workspace_id = $1
      order by g.role, label`,
    [workspaceId],
  );
  const invites = await db.query<{ email: string; role: Role }>("select email, role from invites where workspace_id = $1 and accepted_at is null and role in ('viewer', 'author') order by email", [workspaceId]);
  const hand: Cleared[] = [];
  const left: string[] = [];
  for (const { kind, id, role, label, origin } of rows) {
    if (kind === 'org' || origin === 'tree') left.push(`${label} (${role}${origin === 'tree' ? ', from the scope tree' : ''})`);
    else hand.push({ kind, id, role, label });
  }
  return { hand: [...hand, ...invites.map((i): Cleared => ({ kind: 'invite', id: i.email, role: i.role, label: i.email }))], left };
}

/** A person of the hub as an area clears them. */
export async function clearedPerson(db: Db, userId: string, role: Role): Promise<Cleared> {
  const u = await maybe<{ label: string | null }>(db, 'select coalesce(email, display_name) as label from users where id = $1', [userId]);
  return { kind: 'user', id: userId, role, label: u?.label ?? userId };
}

/** The subjects a fold names, found and never made, so a dry run changes nothing; a name that is no one refuses the fold. */
export async function namedMembers(db: Db, orgId: string, members: Clears[number]['members']): Promise<Cleared[]> {
  const out: Cleared[] = [];
  for (const { who, role } of members) {
    if (who.startsWith('team:') || who.startsWith('group:')) {
      const group = who.startsWith('group:');
      const name = who.slice(who.indexOf(':') + 1).trim();
      const team = name ? await maybe<{ id: string; name: string }>(db, `select id, name from teams where org_id = $1 and ${group ? 'external_group' : 'slug'} = $2`, [orgId, name]) : undefined;
      if (team) out.push({ kind: 'team', id: team.id, role, label: `team ${team.name}` });
      else if (group && name) out.push({ kind: 'group', id: name, role, label: `group ${name}` });
      else throw badRequest(`${who}: no such team; clears names a person by email, team:<slug>, or group:<name>`);
      continue;
    }
    if (!z.string().email().safeParse(who).success) throw badRequest(`${who}: clears names a person by email, team:<slug>, or group:<name>`);
    const email = normalEmail(who);
    const user = await userByEmail(db, orgId, email);
    out.push(user ? { kind: 'user', id: user.id, role, label: email } : { kind: 'invite', id: email, role, label: email });
  }
  return joined(out);
}

/** Clears this list for an area, each set by hand so the scope tree's sync never changes it. With `only`, nobody else stays cleared. */
export async function clearFor(ctx: Pick<AppContext, 'log'>, tx: Db, area: WorkspaceRow, list: readonly Cleared[], o: { readonly by: string | null; readonly only: boolean }): Promise<void> {
  const users: string[] = [];
  const teams: string[] = [];
  const emails: string[] = [];
  for (const c of list) {
    if (c.kind === 'invite') {
      await tx.query(
        `insert into invites (id, org_id, workspace_id, email, role, invited_by) values ($1, $2, $3, $4, $5, $6)
         on conflict (workspace_id, email) do update set role = excluded.role, accepted_at = null`,
        [randomId(), area.org_id, area.id, c.id, c.role, o.by],
      );
      emails.push(c.id);
      continue;
    }
    const id = c.kind === 'group' ? await teamForGroup(tx, area.org_id, c.id, ctx.log) : c.id;
    await setRole(tx, { id: area.id, org_id: area.org_id, kind: 'area', owner_user_id: null }, c.kind === 'user' ? 'user' : 'team', id, c.role);
    (c.kind === 'user' ? users : teams).push(id);
  }
  if (!o.only) return;
  await tx.query("delete from grants where workspace_id = $1 and not ((subject_kind = 'user' and subject_id = any($2::text[])) or (subject_kind = 'team' and subject_id = any($3::text[])))", [area.id, users, teams]);
  await tx.query("delete from invites where workspace_id = $1 and accepted_at is null and role in ('viewer', 'author') and email <> all($2::text[])", [area.id, emails]);
}
