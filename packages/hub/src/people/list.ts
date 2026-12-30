/**
 * The people of a space, and of the organization (VAN-5102), as one reader
 * may see them. A space's list is who runs it and who works in it: whoever
 * finished an item there lately. The organization's is everyone, by team.
 * Each row says what a person's own page says at a glance: their role, the
 * spaces they run and build in that the reader may open, what to ask them,
 * and their first badges. It is a way to find someone, never a ranking: it
 * holds no count and no measure of anyone (VAN-3094), and whoever was only
 * given access is not on it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { ownWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import type { Db } from '../db/db.ts';
import { badgesOfAll, ON_CARD } from '../badges/read.ts';
import type { ShownBadge } from '../badges/shown.ts';
import { personalPrefs } from '../prefs/repo.ts';
import { listScopes, scopeRows } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { labelOf, people, type HeldPerson } from '../shared/facts.ts';
import { stewardsOf } from '../tracking/owner.ts';
import { builders, runners } from './builders.ts';

export interface PersonRow {
  readonly id: string;
  readonly name: string;
  readonly role?: string;
  readonly team?: string;
  /** "Runs Beacon and Comet. Builds in Ember". */
  readonly line?: string;
  readonly ask: readonly string[];
  readonly badges: readonly ShownBadge[];
}

export interface PeopleGroup {
  /** "Runs it", or a team; none where no one has a team. */
  readonly title?: string;
  readonly people: readonly PersonRow[];
}

export const RUNS_IT = 'Runs it';
export const WORKS_IN_IT = 'Works in it';
const NO_TEAM = 'No team yet';
/** How many spaces a row names before it counts the rest. */
const NAMED = 3;

type Space = Pick<AccessibleWorkspace, 'id' | 'name' | 'kind' | 'mirror_live' | 'area_of' | 'scope' | 'program'>;

/** A team's space of its own keeps a list of people: never a person's own space, an area inside another, or a mirror of another tracker. */
export const keepsPeople = (w: Pick<Space, 'kind' | 'mirror_live' | 'area_of'>): boolean => w.kind === 'team' && !w.mirror_live && w.area_of === null;

const sameName = (a: string, b: string): boolean => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;
const byName = (a: { readonly name: string }, b: { readonly name: string }): number => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

/** The organization's own space among these: the one its heading in the Spaces panel opens (web/shell-groups.ts). Its people are everyone. */
export function orgSpace<W extends Space>(spaces: readonly W[], scopes: readonly { readonly id: string; readonly name: string; readonly kind: string; readonly parent?: string | undefined }[]): W | undefined {
  const ids = new Set(scopes.map((s) => s.id));
  const roots = scopes.filter((s) => s.kind === 'organization' && (s.parent === undefined || !ids.has(s.parent)));
  const root = roots.length === 1 ? roots[0]! : undefined;
  return root && spaces.find((w) => keepsPeople(w) && w.scope === root.id && w.program === null && sameName(w.name, root.name));
}

/** The organization's own space, when the reader may open it. */
export async function orgSpaceFor(ctx: AppContext, p: Principal): Promise<AccessibleWorkspace | undefined> {
  const [open, setting] = await Promise.all([ownWorkspaces(ctx.db, p), scopeSetting(ctx.db, p.orgId)]);
  return orgSpace(open, await listScopes(ctx.db, p.orgId, setting.source));
}

interface Place {
  readonly role: string | null;
  readonly team: string | null;
}

const placesOf = async (db: Db, orgId: string): Promise<Map<string, Place>> => new Map((await db.query<Place & { id: string }>('select user_id as id, role, team from person_roles where org_id = $1', [orgId])).map((r) => [r.id, r]));

/** Whether someone is in the organization's list: they work here, and signed in or stand in the catalog of its people. */
const isHere = (x: HeldPerson, places: ReadonlyMap<string, Place>): boolean => !x.disabled && (!x.pending || places.has(x.id));

/** How many people the organization's list holds. */
export async function everyoneCount(db: Db, orgId: string): Promise<number> {
  const all = [...(await people(db, orgId)).byId.values()].filter((x) => !x.disabled);
  const places = all.some((x) => x.pending) ? await placesOf(db, orgId) : new Map<string, Place>();
  return all.filter((x) => isHere(x, places)).length;
}

/** The first few of a list, and how many more there are: "Beacon, Comet, and 2 more". */
export function namesLine(names: readonly string[]): string {
  const rest = names.length - NAMED;
  const said = rest > 0 ? [...names.slice(0, NAMED), `${rest} more`] : names;
  return said.length < 3 ? said.join(' and ') : `${said.slice(0, -1).join(', ')}, and ${said.at(-1)}`;
}

const spacesOf = (rows: readonly { readonly space: string; readonly user: string }[]): Map<string, Set<string>> => {
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.user, (out.get(r.user) ?? new Set()).add(r.space));
  return out;
};

/** The people of `space`, or everyone here when none is named, in the groups the reader reads them in. */
export async function peopleList(ctx: AppContext, p: Principal, space?: Space): Promise<PeopleGroup[]> {
  const [all, opened, runs, builds, places] = await Promise.all([people(ctx.db, p.orgId), ownWorkspaces(ctx.db, p), runners(ctx.db, p.orgId), builders(ctx.db, p.orgId), placesOf(ctx.db, p.orgId)]);
  const open: readonly Space[] = space && !opened.some((w) => w.id === space.id) ? [space, ...opened] : opened;
  const [runsOf, buildsOf] = [spacesOf(runs), spacesOf(builds)];
  const here = [...all.byId.values()].filter((x) => (space ? !x.disabled && (runsOf.get(x.id)?.has(space.id) || buildsOf.get(x.id)?.has(space.id)) : isHere(x, places)));
  const ids = here.map((x) => x.id);
  const [about, badges, scopes, stewards] = await Promise.all([
    personalPrefs(ctx.db, ids, 'profile.about'),
    badgesOfAll(ctx.db, p.orgId, ids, { opens: new Set(opened.map((w) => w.id)), mine: p.viewAs ? undefined : p.userId }),
    scopeRows(ctx.db, p.orgId),
    stewardsOf(ctx.db, p.orgId),
  ]);
  const listed = open.filter(keepsPeople).sort(byName);
  const rows = here.map((x) => {
    const runsHere = listed.filter((w) => runsOf.get(x.id)?.has(w.id));
    const buildsHere = listed.filter((w) => buildsOf.get(x.id)?.has(w.id) && !runsHere.includes(w));
    const after = runsHere.length || buildsHere.length ? [] : scopes.filter((s) => stewards.get(s.id)?.kind === 'user' && stewards.get(s.id)?.id === x.id);
    const said = [
      ['Runs', runsHere],
      ['Builds in', buildsHere],
      ['Looks after', after],
    ] as const;
    const line = said.filter(([, w]) => w.length).map(([does, w]) => `${does} ${namesLine(w.map((s) => s.name))}`).join('. ');
    const place = places.get(x.id);
    const row: PersonRow = { id: x.id, name: x.displayName ?? labelOf(x), ...(place?.role ? { role: place.role } : {}), ...(place?.team ? { team: place.team } : {}), ...(line ? { line } : {}), ask: about(x.id).ask, badges: badges?.get(x.id)?.badges.slice(0, ON_CARD) ?? [] };
    return { row, order: said.findIndex(([, w]) => w.length) };
  });
  // Whoever looks after something first, then by name: what a person answers for, never how much they did.
  const place = (order: number): number => (order < 0 ? 3 : order);
  const sorted = rows.sort((a, b) => place(a.order) - place(b.order) || byName(a.row, b.row)).map((r) => r.row);
  if (space) {
    const runsIt = (x: PersonRow): boolean => runsOf.get(x.id)?.has(space.id) === true;
    return [
      { title: RUNS_IT, people: sorted.filter(runsIt) },
      { title: WORKS_IN_IT, people: sorted.filter((x) => !runsIt(x)) },
    ].filter((g) => g.people.length);
  }
  const teams = new Map<string, PersonRow[]>();
  for (const x of sorted) teams.set(x.team ?? '', [...(teams.get(x.team ?? '') ?? []), x]);
  if (teams.size === 1 && teams.has('')) return [{ people: sorted }];
  const mine = places.get(p.userId)?.team ?? undefined;
  const rank = (team: string): number => (team === '' ? 2 : team === mine ? 0 : 1);
  return [...teams].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, undefined, { sensitivity: 'base' })).map(([team, x]) => ({ title: team || NO_TEAM, people: x }));
}
