/**
 * The Organization room's Access tab (VAN-2017), as a model the app
 * draws: a person lookup that answers everything one person reads,
 * authors, rules, and holds; then people and their rights, teams with
 * their members and where they came from, every workspace's grants, tokens
 * and their reach, standing delegations in force, and deputies. Rights are
 * changed where they always were: a person's page, a space's Members
 * settings, a person's Preferences.
 */
import { ROLE_WORDS } from '../roles.ts';
import type { Access, DelegationRow, DeputyRow, PersonRow, Reach, TokenRow } from '../governance/access.ts';
import { plural } from './library.ts';
import type { Pill } from './admin-view.ts';
import { nameOf } from './people.ts';

/** A token as the page lists it, its days as YYYY-MM-DD. */
export interface TokenLine {
  readonly name: string;
  readonly kind: string;
  readonly maker: string;
  readonly reach: string;
  readonly lastUsed: string;
  readonly expires: string;
}

export interface AccessPerson {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly pills: readonly Pill[];
  readonly teams: string;
  readonly viewAs: boolean;
}

export interface AdminAccessModel {
  readonly sum: string;
  /** Everyone enabled, for the lookup; `picked` is the one it answers for. */
  readonly lookup: { readonly people: readonly { readonly id: string; readonly name: string }[]; readonly picked?: string };
  readonly reach?: {
    readonly id: string;
    readonly name: string;
    readonly note: string;
    readonly viewAs: boolean;
    readonly workspaces: readonly { readonly slug: string; readonly name: string; readonly role: string; readonly via: string; readonly starts: boolean }[];
    readonly rules: readonly { readonly slug: string; readonly name: string; readonly what: string }[];
    readonly held: readonly string[];
  };
  readonly people: readonly AccessPerson[];
  readonly teams: readonly { readonly name: string; readonly slug: string; readonly from: string; readonly members: string; readonly workspaces: number }[];
  readonly grants: readonly { readonly slug: string; readonly name: string; readonly role: 'viewer' | 'author'; readonly who: string; readonly starts: boolean }[];
  readonly tokens: readonly TokenLine[];
  readonly delegations: readonly DelegationRow[];
  readonly deputies: readonly DeputyRow[];
}

const day = (d: Date | null): string => (d ? new Date(d).toISOString().slice(0, 10) : 'Never');

const tokenLine = (t: TokenRow): TokenLine => ({ name: t.name, kind: `${t.kind}${t.agent ? `, ${t.agent}` : ''}`, maker: t.maker, reach: t.reach, lastUsed: day(t.lastUsed), expires: t.expires ? day(t.expires) : 'Never' });

function personPills(p: PersonRow): Pill[] {
  return [
    ...(p.system ? [{ text: ROLE_WORDS[p.system], tone: 'info' }] : []),
    ...(p.reader && p.system !== 'platform' ? [{ text: 'Org reader', tone: 'info' }] : []),
    ...(p.makesWorkspaces ? [{ text: 'Makes team spaces' }] : []),
    ...(p.disabled ? [{ text: 'Disabled', tone: 'bad' }] : []),
    ...(p.pending ? [{ text: 'Not signed in yet' }] : []),
  ];
}

function reachModel(r: Reach, me: string): NonNullable<AdminAccessModel['reach']> {
  return {
    id: r.person.id,
    name: r.person.name,
    note: r.person.system === 'platform' ? 'A Platform admin. They can open every space and approve for an owner. Below is what they can reach as themselves.' : 'What they can reach today.',
    viewAs: r.person.id !== me,
    workspaces: r.workspaces.map((w) => ({ slug: w.slug, name: w.name, role: w.role, via: w.via, starts: w.starts })),
    rules: r.rules.map((x) => ({ slug: x.workspace.slug, name: x.workspace.name, what: x.plain && x.lines ? 'Every record' : x.plain ? 'Records that set no line' : 'Records that set a line' })),
    held: [
      ...r.delegations.map((d) => `delegations/${d.number}: ${d.agent} for ${nameOf(d.forPerson)} over ${d.over}, until ${d.ends}`),
      ...r.tokens.map((t) => `Token ${t.name} (${t.kind}): ${t.reach}`),
      ...r.deputies.map((d) => `Deputy: ${nameOf(d.deputy)} for ${nameOf(d.ruler)} until ${d.until}`),
    ],
  };
}

export function adminAccessModel(a: Access, reach: Reach | undefined, me: string): AdminAccessModel {
  return {
    sum: `${plural(a.people.filter((p) => !p.disabled).length, 'person', 'people')}, ${plural(a.teams.length, 'team')}, ${plural(a.grants.length, 'grant')}, ${plural(a.tokens.length, 'live token')}, and ${plural(a.delegations.length, 'delegation')} in force.`,
    lookup: { people: a.people.filter((p) => !p.disabled).map((p) => ({ id: p.id, name: `${p.name} (${p.label})` })), ...(reach ? { picked: reach.person.id } : {}) },
    ...(reach ? { reach: reachModel(reach, me) } : {}),
    people: a.people.map((p) => ({ id: p.id, name: p.name, label: p.label, pills: personPills(p), teams: p.teams.join(', '), viewAs: !p.disabled && p.id !== me })),
    teams: a.teams.map((t) => ({ name: t.name, slug: t.slug, from: t.group ? `identity group ${t.group}` : 'kept in Vantage', members: t.members.join(', ') || 'Nobody', workspaces: t.workspaces })),
    grants: a.grants.map((g) => ({ slug: g.workspace, name: g.workspaceName, role: g.role, who: g.who, starts: g.starts })),
    tokens: a.tokens.map(tokenLine),
    delegations: a.delegations,
    deputies: a.deputies,
  };
}
