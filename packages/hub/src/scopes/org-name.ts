import type { Db } from '../db/db.ts';
import { listScopes } from './repo.ts';
import { scopeSetting } from './setting.ts';

/** The organization's own name: what the top of its tree is called; none while the tree has no organization at its top. */
export async function orgName(db: Db, orgId: string): Promise<string | undefined> {
  const tree = await listScopes(db, orgId, (await scopeSetting(db, orgId)).source);
  const ids = new Set(tree.map((s) => s.id));
  return tree.find((s) => s.kind === 'organization' && (s.parent === undefined || !ids.has(s.parent)))?.name;
}
