/**
 * What AI cost, rolled up the organization's tree. Building counts for the
 * department whose space pays for it. Chats and planning, and building in
 * no department's space, stand on no space, and what a gateway counted
 * that no agent reported says nothing of its use, so they count for the
 * department of the person who spent it. A program's own scope is no
 * roll-up of its own: what stands on it counts for the department above.
 * Everything here is a total by scope or by space, never by person. Pure.
 */
import type { Scope } from '../../scopes/repo.ts';

/** One sum the hub read: a week's spend of one kind, on a space or by a person. */
export interface SpendRow {
  readonly kind: 'building' | 'talking' | 'unreported';
  /** The space that paid for building; null for talking, for what nobody reported, and for building in no team's space. */
  readonly space: string | null;
  readonly name: string | null;
  readonly slug: string | null;
  /** The scope that owns the space. */
  readonly scope: string | null;
  /** Who spent what stands on no space, by their id or by an address the hub knows nobody by; it only places the money, and no answer names them. */
  readonly person: string | null;
  /** The Monday of its week. */
  readonly week: string;
  readonly usd: number;
  /** Of it, what was spent this month. */
  readonly month: number;
}

/** What a sum was spent on within a scope: one space, talking, building in no space, or what no agent reported. */
export const TALKING = '~talking';
export const NOWHERE = '~nowhere';
export const UNREPORTED = '~unreported';

const NAMES: Readonly<Record<string, string>> = { [TALKING]: 'Chats and planning', [NOWHERE]: 'Building in no space', [UNREPORTED]: 'Not reported' };

export interface Placed {
  readonly scope: string;
  /** A space's id, or one of the parts no space holds. */
  readonly on: string;
  readonly name: string;
  readonly kind: SpendRow['kind'];
  readonly week: string;
  readonly usd: number;
  readonly month: number;
}

export interface Tree {
  readonly scopes: readonly Scope[];
  /** The kinds of scope that are programs. */
  readonly programs: readonly string[];
}

const byId = (t: Tree): ReadonlyMap<string, Scope> => new Map(t.scopes.map((s) => [s.id, s]));

/** The department a scope's money counts for: itself, or the nearest above it that is no program; the root when the tree holds none. */
export function departmentOf(t: Tree, id: string | null | undefined): string | undefined {
  const all = byId(t);
  const seen = new Set<string>();
  for (let at = id ? all.get(id) : undefined; at && !seen.has(at.id); at = at.parent !== undefined ? all.get(at.parent) : undefined) {
    if (!t.programs.includes(at.kind)) return at.id;
    seen.add(at.id);
  }
  return t.scopes.find((s) => (s.parent === undefined || !all.has(s.parent)) && !t.programs.includes(s.kind))?.id;
}

/**
 * Each person's department. The catalog says it first, where it relates
 * them to a scope (`works`). Else the identity groups they sign in with do:
 * the deepest scope that names one of theirs. Someone neither places
 * counts where they lead: a department's people are its steward and
 * its groups' people, as its front page lists them. One who leads several
 * counts for the highest. `leads` is each scope's steward, by its id.
 */
export function peoplePlaces(t: Tree, groups: ReadonlyMap<string, readonly string[]>, leads: ReadonlyMap<string, string>, works: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const all = byId(t);
  const depth = (s: Scope): number => {
    let n = 0;
    for (let at: Scope | undefined = s; at?.parent !== undefined && n <= all.size; at = all.get(at.parent)) n++;
    return n;
  };
  const deepest = t.scopes.filter((s) => !t.programs.includes(s.kind)).map((s) => ({ s, d: depth(s) })).sort((a, b) => b.d - a.d || a.s.id.localeCompare(b.s.id));
  // From the deepest up, so the highest a person leads is the one that stays.
  const places = new Map(deepest.flatMap(({ s }) => (leads.has(s.id) ? [[leads.get(s.id)!, s.id] as const] : [])));
  for (const [person, theirs] of groups) {
    const at = deepest.find(({ s }) => s.groups?.some((g) => theirs.includes(g)));
    if (at) places.set(person, at.s.id);
  }
  for (const [person, scope] of works) if (all.has(scope)) places.set(person, scope);
  return places;
}

/** Each sum on the department it counts for. */
export function placed(t: Tree, rows: readonly SpendRow[], people: ReadonlyMap<string, string>): Placed[] {
  return rows.flatMap((r) => {
    const scope = r.space !== null ? departmentOf(t, r.scope) : departmentOf(t, r.person === null ? null : people.get(r.person));
    if (scope === undefined) return [];
    const on = r.kind === 'talking' ? TALKING : r.kind === 'unreported' ? UNREPORTED : (r.space ?? NOWHERE);
    return [{ scope, on, name: NAMES[on] ?? r.name ?? 'A space', kind: r.kind, week: r.week, usd: r.usd, month: r.month }];
  });
}

/** The scopes right under one that roll up into it, by name; programs are none of them. */
export const childrenOf = (t: Tree, id: string): readonly Scope[] => t.scopes.filter((s) => s.parent === id && !t.programs.includes(s.kind)).sort((a, b) => a.name.localeCompare(b.name));

/** What stands on a scope and on every scope under it. */
export function under(t: Tree, rows: readonly Placed[], id: string): Placed[] {
  const ids = new Set<string>();
  const walk = (at: string): void => {
    if (ids.has(at)) return;
    ids.add(at);
    for (const s of t.scopes) if (s.parent === at) walk(s.id);
  };
  walk(id);
  return rows.filter((r) => ids.has(r.scope));
}

/** One part of a scope's spend, with what it holds. */
export interface Part {
  readonly key: string;
  readonly name: string;
  readonly rows: readonly Placed[];
  readonly parts?: readonly Part[];
}

const sum = (rows: readonly Placed[], of: 'usd' | 'month'): number => rows.reduce((n, r) => n + r[of], 0);
export const monthOf = (rows: readonly Placed[]): number => sum(rows, 'month');
export const spentOf = (rows: readonly Placed[]): number => sum(rows, 'usd');

/** The parts of a scope: each department right under it and what stands on the scope itself, those with nothing too; else each space it owns, with what no space holds beside them. */
export function partsOf(t: Tree, rows: readonly Placed[], s: Scope, home: (s: Scope) => string | undefined, deep = true): readonly Part[] {
  const kids = childrenOf(t, s.id);
  const own = rows.filter((r) => r.scope === s.id);
  if (kids.length) {
    const parts = kids.map((k): Part => ({ key: k.id, name: k.name, rows: under(t, rows, k.id), ...(deep ? { parts: partsOf(t, rows, k, home, false) } : {}) }));
    return [...parts, { key: s.id, name: `${s.name} itself`, rows: own, ...(deep ? { parts: spacesOf(own, s, home(s)) } : {}) }];
  }
  return spacesOf(own, s, home(s));
}

function spacesOf(own: readonly Placed[], s: Scope, home: string | undefined): readonly Part[] {
  const by = new Map<string, Placed[]>();
  for (const r of own) by.set(r.on, [...(by.get(r.on) ?? []), r]);
  return [...by].map(([on, rows]) => ({ key: on, name: on === home ? `${s.name} itself` : rows[0]!.name, rows }));
}
