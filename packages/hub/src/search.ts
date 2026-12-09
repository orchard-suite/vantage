/** Full-text search over documents, scoped to the reader's own library: an admin finds the rest in the admin console. */
import { timed } from './load/work.ts';
import type { Db } from './db/db.ts';
import type { Principal } from './auth/principal.ts';
import { memberWorkspaces } from './authz.ts';
import { joinedWorkspaceIds } from './bundles/repo.ts';
import type { DocumentForm } from './documents/form.ts';
import { accessView, documentShown } from './access/narrowing.ts';
import { keySearch } from './tracking/keys.ts';

export interface SearchHit {
  readonly documentId: string;
  readonly documentSlug: string;
  readonly workspaceSlug: string;
  readonly name: string;
  readonly headline: string;
  readonly rank: number;
  /** What it holds (VAN-3041); null for one not drawn since forms were kept. */
  readonly form: DocumentForm | null;
}

export interface SearchScope {
  /** Which personal workspaces to look in: true (the reader's library, the default), 'own' (only the reader's own, as a search across the hub does, VAN-5008), or false (none). */
  readonly personal?: boolean | 'own';
}

/** The workspace ids a search looks in: the reader's library, with the personal workspaces the scope lets in. */
export async function searchWorkspaceIds(db: Db, p: Principal, scope: SearchScope = {}): Promise<string[]> {
  const personal = scope.personal ?? true;
  return (await memberWorkspaces(db, p)).filter((w) => w.kind === 'team' || personal === true || (personal === 'own' && w.owner_user_id === p.userId)).map((w) => w.id);
}

/** Documents that match; the time is counted as search in the load ledger (VAN-3107). */
export function searchDocuments(db: Db, p: Principal, query: string, limit = 20, scope: SearchScope = {}): Promise<SearchHit[]> {
  return timed('search', () => matchDocuments(db, p, query, limit, scope));
}

async function matchDocuments(db: Db, p: Principal, query: string, limit: number, scope: SearchScope): Promise<SearchHit[]> {
  // Documents also reach the bundles the reader joined (VAN-3049); there, the access view keeps all a bundle of theirs does not hold. Records never travel by bundle.
  const ids = [...new Set([...(await searchWorkspaceIds(db, p, scope)), ...(await joinedWorkspaceIds(db, p))])];
  if (!ids.length || !query.trim()) return [];
  const words = await keySearch(db, p.orgId, query);
  const rows = await db.query<{ id: string; slug: string; wslug: string; name: string; headline: string; rank: number; form: DocumentForm | null }>(
    `select d.id, d.slug, w.slug as wslug, d.name, d.form,
            ts_headline('english', coalesce(d.search_text, v.yaml, d.name), websearch_to_tsquery('english', $1), 'MaxFragments=1, MaxWords=12, MinWords=4') as headline,
            ts_rank(d.search, websearch_to_tsquery('english', $1)) as rank
       from documents d
       join workspaces w on w.id = d.workspace_id
       left join versions v on v.id = d.head_version_id
       ${accessView('$2', '$4', '$5')}
      where d.workspace_id = any($2::text[]) and d.search @@ websearch_to_tsquery('english', $1) and ${documentShown('d')}
      order by rank desc, d.name
      limit $3`,
    [words, ids, Math.min(limit, 100), p.userId, [...p.teamIds]],
  );
  return rows.map((r) => ({ documentId: r.id, documentSlug: r.slug, workspaceSlug: r.wslug, name: r.name, headline: r.headline, rank: Number(r.rank), form: r.form }));
}
