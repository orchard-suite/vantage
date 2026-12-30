/**
 * The Organization room's Teams tab (VAN-5048), as a model the app draws:
 * every team, where it comes from, its members, and the spaces it opens. An
 * admin makes one here and says who is in it; the sign-in groups keep the
 * members of a team that mirrors one.
 */
import type { Access } from '../governance/access.ts';
import { plural } from './library.ts';

export interface TeamLine {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  /** The identity group it mirrors, which keeps its members; absent for a team kept here. */
  readonly group?: string;
  readonly members: readonly { readonly id: string; readonly label: string }[];
  readonly workspaces: string;
}

export interface OrgTeams {
  readonly rows: readonly TeamLine[];
  readonly people: readonly { readonly id: string; readonly label: string }[];
}

export function orgTeams(a: Access): OrgTeams {
  const id = new Map(a.people.map((p) => [p.label, p.id]));
  return {
    rows: a.teams.map((t) => ({ id: t.id, name: t.name, slug: t.slug, ...(t.group ? { group: t.group } : {}), members: t.members.map((label) => ({ id: id.get(label) ?? label, label })), workspaces: `opens ${plural(t.workspaces, 'space')}` })),
    people: a.people.filter((p) => !p.disabled).map((p) => ({ id: p.id, label: p.label })),
  };
}
