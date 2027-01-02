/**
 * What the Access page reads (VAN-2017): people and their rights, teams with
 * their members and where each came from, every workspace's grants, tokens
 * and their reach, agents, standing delegations in force, deputies, and for
 * one person everything they can reach. Workspace reach is read through the
 * same `memberWorkspaces` the sign-in uses, and who rules through the gate's
 * own `authorityOf`, so the page shows what the hub does.
 */
import { stakeholdersIn } from '../filers.ts';
import { desksOf, rosters, type DeskRole } from '../service-desk/roster.ts';
import type { Db } from '../db/db.ts';
import { memberTeams } from '../auth/identity.ts';
import type { Principal, SystemRole } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { STARTS, startsIn } from '../starters.ts';
import { dayOf } from '../day.ts';
import { ACT_WORDS, type PolicyAct } from '../tracking/standing.ts';
import { governance, type WorkspaceRule } from './model.ts';

export interface PersonRow {
  readonly id: string;
  readonly label: string;
  readonly name: string;
  readonly system: SystemRole | null;
  /** An org reader opens every workspace as a viewer. */
  readonly reader: boolean;
  readonly makesWorkspaces: boolean;
  readonly disabled: boolean;
  readonly pending: boolean;
  readonly teams: readonly string[];
}

export interface TeamRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  /** The identity group it mirrors; null for a team kept in the hub. */
  readonly group: string | null;
  readonly members: readonly string[];
  /** Workspaces it holds a grant in. */
  readonly workspaces: number;
}

export interface GrantRow {
  readonly workspace: string;
  readonly workspaceName: string;
  /** A stakeholder is no grant (VAN-3155): they read the space's open requests and its roadmap in public. */
  readonly role: 'stakeholder' | 'viewer' | 'author' | DeskRole;
  readonly to: 'user' | 'team' | 'org';
  readonly who: string;
  /** They may start builders there, by this grant or as its owner (VAN-2045). */
  readonly starts: boolean;
  /** Nobody named them: they manage the space's owner. */
  readonly manages?: true;
}

export interface TokenRow {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly maker: string;
  readonly agent: string | null;
  /** Where it reaches, in words. */
  readonly reach: string;
  readonly lastUsed: Date | null;
  readonly expires: Date | null;
}

export interface DelegationRow {
  readonly number: number;
  readonly agent: string;
  readonly forPerson: string;
  readonly grantedBy: string;
  readonly over: string;
  readonly acts: readonly string[];
  readonly ends: string;
}

export interface DeputyRow {
  readonly ruler: string;
  readonly deputy: string;
  readonly until: string;
}

export interface Access {
  readonly people: readonly PersonRow[];
  readonly teams: readonly TeamRow[];
  readonly grants: readonly GrantRow[];
  readonly tokens: readonly TokenRow[];
  readonly delegations: readonly DelegationRow[];
  readonly deputies: readonly DeputyRow[];
}

export async function access(db: Db, orgId: string): Promise<Access> {
  const teamsOf = await db.query<{ user_id: string; name: string }>('select m.user_id, t.name from team_members m join teams t on t.id = m.team_id where t.org_id = $1 order by t.name', [orgId]);
  const people = (
    await db.query<{ id: string; label: string; name: string; system_role: SystemRole | null; is_reader: boolean; can_create_workspaces: boolean; disabled: boolean; pending: boolean }>(
      `select id, coalesce(lower(email), subject) as label, coalesce(display_name, email, subject) as name, system_role, is_reader, can_create_workspaces, disabled_at is not null as disabled, pending_since is not null as pending
         from users where org_id = $1 and merged_into is null and not outside order by disabled_at is not null, lower(coalesce(display_name, email, subject))`,
      [orgId],
    )
  ).map((u) => ({ id: u.id, label: u.label, name: u.name, system: u.system_role, reader: u.is_reader, makesWorkspaces: u.can_create_workspaces, disabled: u.disabled, pending: u.pending, teams: teamsOf.filter((t) => t.user_id === u.id).map((t) => t.name) }));
  const labels = new Map(people.map((p) => [p.id, p.label]));
  const teamRows = await db.query<{ id: string; name: string; slug: string; external_group: string | null; workspaces: number }>(
    `select t.id, t.name, t.slug, t.external_group, (select count(*)::int from grants g where g.subject_kind = 'team' and g.subject_id = t.id) as workspaces from teams t where t.org_id = $1 order by t.name`,
    [orgId],
  );
  const members = await db.query<{ team_id: string; user_id: string }>('select m.team_id, m.user_id from team_members m join teams t on t.id = m.team_id where t.org_id = $1', [orgId]);
  const teams = teamRows.map((t) => ({ id: t.id, name: t.name, slug: t.slug, group: t.external_group, workspaces: t.workspaces, members: members.filter((m) => m.team_id === t.id).map((m) => labels.get(m.user_id) ?? m.user_id).sort() }));
  const teamNames = new Map(teams.map((t) => [t.id, t.name]));
  const whoIs = (kind: 'user' | 'team' | 'org', id: string): string => (kind === 'org' ? 'everyone in the organization' : kind === 'team' ? (teamNames.get(id) ?? id) : (labels.get(id) ?? id));
  const granted: GrantRow[] = (
    await db.query<{ slug: string; name: string; role: 'viewer' | 'author'; starts: boolean; subject_kind: 'user' | 'team' | 'org'; subject_id: string }>(
      `select w.slug, w.name, x.role, (x.starts and x.subject_kind = 'team') or (x.subject_kind = 'user' and ${STARTS('x.subject_id')}) as starts, x.subject_kind, x.subject_id from grants x join workspaces w on w.id = x.workspace_id where x.org_id = $1 and w.disabled_at is null order by w.name, x.role desc`,
      [orgId],
    )
  ).map((g) => ({ workspace: g.slug, workspaceName: g.name, role: g.role, starts: g.starts, to: g.subject_kind, who: whoIs(g.subject_kind, g.subject_id) }));
  const spaces = await db.query<{ id: string; slug: string; name: string }>('select id, slug, name from workspaces where org_id = $1', [orgId]);
  const slugs = new Map(spaces.map((w) => [w.id, w.slug]));
  const spaceNames = new Map(spaces.map((w) => [w.id, w.name]));
  const stakes = (await stakeholdersIn(db, orgId)).map((s): GrantRow => ({ workspace: slugs.get(s.workspaceId)!, workspaceName: spaceNames.get(s.workspaceId)!, role: 'stakeholder', starts: false, to: s.kind, who: whoIs(s.kind, s.id), ...(s.manages ? { manages: true as const } : {}) }));
  const desks = (await rosters(db, orgId)).map((d): GrantRow => ({ workspace: d.slug, workspaceName: d.name, role: `desk ${d.standing}`, starts: false, to: d.kind, who: whoIs(d.kind, d.id) }));
  const grants = [...granted, ...stakes, ...desks].sort((a, b) => (a.workspaceName < b.workspaceName ? -1 : a.workspaceName > b.workspaceName ? 1 : 0));
  const tokens = (
    await db.query<{ id: string; name: string; kind: string; user_id: string | null; agent: string | null; scope: { workspaceId?: string; workspaceIds?: string[]; reach?: string; role?: string }; last_used_at: Date | null; expires_at: Date | null }>(
      `select t.id, t.name, t.kind, t.user_id, a.name || coalesce(' on ' || a.host, '') as agent, t.scope, t.last_used_at, t.expires_at from tokens t left join agents a on a.id = t.agent_id
        where t.org_id = $1 and t.revoked_at is null and (t.expires_at is null or t.expires_at > now()) order by t.last_used_at desc nulls last`,
      [orgId],
    )
  ).map((t) => {
    const s = t.scope ?? {};
    const reach = t.kind === 'personal' ? 'everything its maker reaches' : s.reach === 'maker' ? `every space its maker opens, as ${s.role ?? 'author'}` : s.workspaceIds ? `${s.workspaceIds.map((id) => slugs.get(id) ?? id).join(', ')}, as ${s.role ?? 'author'}` : s.workspaceId ? `${slugs.get(s.workspaceId) ?? s.workspaceId}, as ${s.role ?? 'author'}` : 'nothing';
    return { id: t.id, name: t.name, kind: t.kind, maker: t.user_id ? (labels.get(t.user_id) ?? t.user_id) : 'the hub', agent: t.agent, reach, lastUsed: t.last_used_at, expires: t.expires_at };
  });
  const delegations = (
    await db.query<{ number: number; agent: string | null; agent_user: string; granted_by: string; scope: string | null; kind: string | null; policy: PolicyAct[]; ends: string }>(
      `select s.number, a.name || coalesce(' on ' || a.host, '') as agent, s.agent_user, s.granted_by, s.scope, k.address as kind, s.policy, to_char(s.ends, 'YYYY-MM-DD') as ends
         from standing_delegations s left join agents a on a.id = s.agent_id left join item_kinds k on k.id = s.kind_id
        where s.org_id = $1 and s.revoked_at is null and s.ends >= $2::date order by s.number`,
      [orgId, dayOf()],
    )
  ).map((d) => ({ number: d.number, agent: d.agent ?? 'an agent', forPerson: labels.get(d.agent_user) ?? d.agent_user, grantedBy: labels.get(d.granted_by) ?? d.granted_by, over: d.scope ? `scope ${d.scope}` : `kind ${d.kind ?? 'unknown'}`, acts: d.policy.map((a) => ACT_WORDS[a] ?? a), ends: d.ends }));
  const deputies = await db.query<DeputyRow>(
    `select coalesce(lower(u.email), u.subject) as ruler, coalesce(lower(d2.email), d2.subject) as deputy, to_char(d.until, 'YYYY-MM-DD') as until
       from deputies d join users u on u.id = d.user_id join users d2 on d2.id = d.deputy_id where d.org_id = $1 and d.until >= current_date order by 1, 2`,
    [orgId],
  );
  return { people, teams, grants, tokens, delegations, deputies };
}

/** One person's reach: each workspace they open, with the role and the grant; each workspace whose records they rule; what they hold. */
export interface Reach {
  readonly person: PersonRow;
  readonly workspaces: readonly { slug: string; name: string; role: string; via: string; starts: boolean }[];
  readonly rules: readonly { workspace: WorkspaceRule; lines: boolean; plain: boolean }[];
  readonly delegations: readonly DelegationRow[];
  readonly tokens: readonly TokenRow[];
  readonly deputies: readonly DeputyRow[];
}

export async function reachOf(db: Db, orgId: string, a: Access, userId: string): Promise<Reach | undefined> {
  const person = a.people.find((p) => p.id === userId);
  if (!person) return undefined;
  const teamIds = await memberTeams(db, userId, orgId);
  const as: Principal = { userId, orgId, subject: person.label, ...(person.system ? { system: person.system } : {}), ...(person.reader ? { reader: true as const } : {}), teamIds, surface: 'system', via: 'none' };
  const open = await memberWorkspaces(db, as);
  const starts = await startsIn(db, as);
  // A person stands one way in a space, so one it opens to is told by that alone.
  const stakes = new Map(a.grants.filter((x) => x.role === 'stakeholder' && (x.to === 'org' || (x.to === 'user' ? x.who === person.label : person.teams.includes(x.who))) && !open.some((w) => w.slug === x.workspace)).map((x) => [x.workspace, x]));
  // A place on a service desk stands beside whatever else the space gives them.
  const desks = (await desksOf(db, as)).map((d) => ({ slug: d.slug, name: d.name, role: `desk ${d.standing}`, via: 'named on its service desk', starts: false }));
  const g = await governance(db, orgId);
  return {
    person,
    workspaces: [...open.map((w) => ({ slug: w.slug, name: w.name, role: w.role, via: w.kind === 'personal' ? 'their own' : w.granted ? `a ${w.granted} grant` : 'owner', starts: starts(w) })), ...[...stakes.values()].map((x) => ({ slug: x.workspace, name: x.workspaceName, role: x.role, via: x.manages ? 'managing its owner' : 'named a stakeholder', starts: false })), ...desks],
    rules: g.workspaces.filter((w) => w.rulers.includes(person.label) || w.lineRulers.includes(person.label)).map((w) => ({ workspace: w, plain: w.rulers.includes(person.label), lines: w.lineRulers.includes(person.label) })),
    delegations: a.delegations.filter((d) => d.forPerson === person.label || d.grantedBy === person.label),
    tokens: a.tokens.filter((t) => t.maker === person.label),
    deputies: a.deputies.filter((d) => d.ruler === person.label || d.deputy === person.label),
  };
}
