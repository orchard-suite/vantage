/**
 * Which department each person works in, for the Control room (VAN-5048):
 * the place the catalog's fill keeps for them under any address they are
 * known by, and every department over it in the organization's own tree.
 * The organization itself is over everybody, so it is named for nobody but
 * whoever works right under it.
 */
import type { AppContext } from '../../context.ts';
import { listScopes, type Scope } from '../../scopes/repo.ts';
import { scopeSetting } from '../../scopes/setting.ts';
import { mailOf, type People } from '../../shared/facts.ts';
import type { PaneDepartment } from './shape.ts';

export interface Departments {
  readonly list: readonly PaneDepartment[];
  /** Each person's own department, then each one over it, by the person's id. */
  readonly of: ReadonlyMap<string, readonly string[]>;
}

/** The department placed in and each over it, up to the organization, which is left out unless it is the place itself. */
function up(at: string, tree: ReadonlyMap<string, Scope>, top: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let s = tree.get(at); s && !out.includes(s.id); s = s.parent === undefined ? undefined : tree.get(s.parent)) if (!out.length || !top.has(s.id)) out.push(s.id);
  return out;
}

export function departmentsFrom(scopes: readonly Scope[], placed: ReadonlyMap<string, string>): Departments {
  const tree = new Map(scopes.map((s) => [s.id, s]));
  const roots = scopes.filter((s) => s.parent === undefined || !tree.has(s.parent));
  const top = new Set(roots.filter((s) => s.kind === 'organization' || roots.length === 1).map((s) => s.id));
  const of = new Map([...placed].flatMap(([id, at]) => (tree.has(at) ? [[id, up(at, tree, top)] as const] : [])));
  const kept = new Set([...of.values()].flat());
  const under = new Map<string | undefined, Scope[]>();
  for (const id of kept) {
    const s = tree.get(id)!;
    const parent = !top.has(id) && s.parent !== undefined && !top.has(s.parent) && kept.has(s.parent) ? s.parent : undefined;
    under.set(parent, [...(under.get(parent) ?? []), s]);
  }
  const walk = (parent: string | undefined): PaneDepartment[] => (under.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name)).flatMap((s) => [{ id: s.id, name: s.name, ...(parent === undefined ? {} : { parent }) }, ...walk(s.id)]);
  return { list: walk(undefined), of };
}

export async function departmentsOf(ctx: AppContext, orgId: string, folk: People): Promise<Departments> {
  const db = ctx.dbRead;
  const [scopes, places] = await Promise.all([
    scopeSetting(db, orgId).then((s) => listScopes(db, orgId, s.source)),
    db.query<{ address: string; user_id: string | null; scope: string }>('select address, user_id, scope from person_places where org_id = $1 order by address', [orgId]),
  ]);
  const byAddress = new Map(places.map((x) => [x.address, x.scope]));
  const byPerson = new Map(places.flatMap((x) => (x.user_id === null ? [] : [[folk.byId.get(x.user_id)?.id ?? x.user_id, x.scope] as const])));
  const mail = mailOf(folk);
  const placed = folk.everyone.flatMap((u) => {
    const at = byPerson.get(u.id) ?? (mail.get(u.id) ?? []).flatMap((a) => byAddress.get(a) ?? [])[0];
    return at === undefined ? [] : [[u.id, at] as const];
  });
  return departmentsFrom(scopes, new Map(placed));
}
