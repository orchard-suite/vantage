/**
 * The commits sessions made for an item that have not reached its proof
 * (VANW-1456): each one a session said it made, naming the item by any key
 * it held, in a repository the hub reads the landings of. Work is not done
 * while one waits to be merged, whatever ticked its lines. A commit that
 * was amended or squashed never lands under its own hash, so a commit of
 * the same repository that names the item and was made after it stands in
 * its place.
 */
import type { Db } from '../db/db.ts';
import { parseCommitTarget } from './commit-target.ts';
import type { ItemState } from './state.ts';

/** Each item's commits not merged yet, by its id, newest first; an item with none is left out. */
export async function unmergedIn(db: Db, items: readonly Pick<ItemState, 'id' | 'links'>[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!items.length) return out;
  const rows = await db.query<{ id: string; repository: string; sha: string; at: Date }>(
    `select k.item_id as id, c.repository, c.sha, c.at from item_keys k join run_commits c on c.org_id = k.org_id and c.work @> array[k.key]
      where k.item_id = any($1::text[]) and exists (select 1 from repository_commits r where r.org_id = c.org_id and r.repository = c.repository)
      order by c.at desc, c.sha`,
    [items.map((i) => i.id)],
  );
  const links = new Map(items.map((i) => [i.id, i.links]));
  for (const r of rows) {
    const landed = links.get(r.id)!.some((l) => {
      const c = l.rel === 'proof' ? parseCommitTarget(l.target) : undefined;
      return !!c && c.repository === r.repository && (c.sha.startsWith(r.sha) || Date.parse(c.at) > new Date(r.at).getTime());
    });
    const have = out.get(r.id) ?? [];
    if (!landed && !have.includes(r.sha)) out.set(r.id, [...have, r.sha]);
  }
  return out;
}
