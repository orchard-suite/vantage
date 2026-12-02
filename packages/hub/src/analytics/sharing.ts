/**
 * Whether a scope's numbers by person leave in the dataset tables
 * (VAN-3094). Each scope may say yes or no; the nearest scope at or above a
 * fact's scope that says decides, and unset all the way up, they stay.
 * Totals by scope and program always leave.
 */
import type { Db } from '../db/db.ts';

/** The scopes whose numbers by person go into the tables. */
export async function sharedScopes(db: Db, orgId: string): Promise<string[]> {
  const said = new Map((await db.query<{ scope: string; people: boolean }>('select scope, people from scope_sharing where org_id = $1', [orgId])).map((r) => [r.scope, r.people]));
  if (![...said.values()].some(Boolean)) return [];
  const tree = await db.query<{ id: string; parent: string | null }>('select id, parent from scopes where org_id = $1', [orgId]);
  const parent = new Map(tree.map((s) => [s.id, s.parent]));
  const shares = (id: string): boolean => {
    const seen = new Set<string>();
    for (let at: string | null | undefined = id; at && !seen.has(at); at = parent.get(at)) {
      seen.add(at);
      const v = said.get(at);
      if (v !== undefined) return v;
    }
    return false;
  };
  return tree.filter((s) => shares(s.id)).map((s) => s.id);
}
