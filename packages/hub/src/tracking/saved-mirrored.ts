/**
 * The saved queries a mirror keeps from its tracker's filters (VAN-3175
 * point 7), each found by its `origin`. While the mirror is live its
 * tracker writes them, and nobody else does; after the cutover each is its
 * owner's like any other.
 */
import { randomId } from '../crypto.ts';
import { maybe, type Db } from '../db/db.ts';

/** In SQL, whether saved query `q` is a live mirror's own. */
export const MIRRORED_QUERY = '(q.origin is not null and exists (select 1 from workspace_mirrors m where m.workspace_id = q.workspace_id and m.live))';

export interface MirroredQuery {
  readonly orgId: string;
  readonly workspaceId: string;
  readonly origin: string;
  /** The slug a new one takes, with a number after it when another query holds it. */
  readonly slug: string;
  readonly name: string;
  readonly text: string;
  readonly owner: string;
}

/** Keeps one as its tracker has it, under the slug it already has; answers the slug. */
export async function keepMirrored(db: Db, q: MirroredQuery): Promise<string> {
  const name = q.name.slice(0, 200);
  const had = await maybe<{ id: string; slug: string; name: string; text: string }>(db, 'select id, slug, name, text from saved_queries where workspace_id = $1 and origin = $2', [q.workspaceId, q.origin]);
  if (had) {
    if (had.name !== name || had.text !== q.text) await db.query('update saved_queries set name = $2, text = $3, updated_at = now() where id = $1', [had.id, name, q.text]);
    return had.slug;
  }
  for (let n = 1; ; n++) {
    const slug = n === 1 ? q.slug.slice(0, 64) : `${q.slug.slice(0, 58)}-${n}`;
    const [row] = await db.query<{ slug: string }>('insert into saved_queries (id, org_id, slug, name, text, owner_id, workspace_id, origin) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (org_id, slug) do nothing returning slug', [randomId(), q.orgId, slug, name, q.text, q.owner, q.workspaceId, q.origin]);
    if (row) return row.slug;
  }
}

/** Takes away the space's queries of this origin that its tracker's tiles no longer show. */
export async function dropMirrored(db: Db, workspaceId: string, origin: string, keep: readonly string[]): Promise<void> {
  await db.query('delete from saved_queries where workspace_id = $1 and starts_with(origin, $2) and origin <> all($3::text[])', [workspaceId, origin, keep]);
}
