/**
 * Which scope owns an item's work (VAN-3050): the one team a lane, a
 * forecast, and a load all count it under. A team that owns the item
 * itself comes first, wherever the item sits. Then the item's place: the
 * scope it names, else its space's. The nearest team at or above that
 * place owns it, else the nearest program, else the place itself. An item
 * in a space with no scope belongs to the program the space serves, and
 * else to no scope: its space stands in for one where a lane needs a name.
 */
import type { Db } from '../db/db.ts';
import { spaces as heldSpaces } from '../shared/facts.ts';
import { teamsNamed } from '../tracking/owner.ts';
import { isProgram, isProgramKind, treeOf } from '../steering/rules.ts';
import { scopeRows } from './repo.ts';

/** What of an item says who owns its work. */
export interface OwnedAt {
  readonly scope: string | null;
  readonly workspaceId: string;
  /** The hub team that owns it, by id. */
  readonly team: string | null;
}

export interface Owning {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

export interface Owners {
  /** The scope that owns an item's work; undefined when no scope does. */
  readonly of: (at: OwnedAt) => Owning | undefined;
  readonly byId: ReadonlyMap<string, Owning>;
}

/** The scopes work may be shared among, by name: the teams, then the programs. */
export function sharersOf(o: Owners): { readonly id: string; readonly name: string }[] {
  const named = (is: (s: Owning) => boolean) => [...o.byId.values()].filter(is).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  return [...named((s) => isTeam(s.kind)), ...named((s) => isProgramKind(s.kind))];
}

const isTeam = (kind: string | undefined): boolean => kind?.trim().toLowerCase() === 'team';

/** The organization's owners, from its held scope tree and spaces: one answer for every item, with no read of its own. */
export async function ownersOf(db: Db, orgId: string): Promise<Owners> {
  const [rows, tree, spaces] = await Promise.all([scopeRows(db, orgId), treeOf(db, orgId), heldSpaces(db, orgId)]);
  const byId = new Map<string, Owning>(rows.map((s) => [s.id, { id: s.id, name: s.name, kind: s.kind }]));
  const teamScope = new Map<string, string>();
  for (const s of rows) if (isTeam(s.kind)) for (const t of await teamsNamed(db, orgId, s.id.split(':')[1] ?? s.id)) if (!teamScope.has(t)) teamScope.set(t, s.id);
  const placed = new Map<string, string | undefined>();
  const above = (scope: string): string | undefined => {
    if (placed.has(scope)) return placed.get(scope);
    let team: string | undefined;
    let program: string | undefined;
    const seen = new Set<string>();
    for (let at: string | null | undefined = scope; at && !seen.has(at); at = tree.parents.get(at)) {
      seen.add(at);
      if (team === undefined && isTeam(tree.kinds.get(at))) team = at;
      if (program === undefined && isProgram(tree, at)) program = at;
    }
    const out = team ?? program ?? (byId.has(scope) ? scope : undefined);
    placed.set(scope, out);
    return out;
  };
  const of = (at: OwnedAt): Owning | undefined => {
    const own = at.team ? teamScope.get(at.team) : undefined;
    if (own) return byId.get(own);
    const w = spaces.byId.get(at.workspaceId);
    const native = w && w.sister_id !== null ? spaces.byId.get(w.sister_id) : undefined;
    for (const place of [at.scope, w?.scope ?? native?.scope, w?.program ?? native?.program]) {
      const owner = place ? above(place) : undefined;
      if (owner) return byId.get(owner);
    }
    return undefined;
  };
  return { of, byId };
}
