/**
 * Where an archived mirror's addresses lead (VAN-3209). When a team leaves
 * its tracker the mirror's work moves into the team's own space, and every
 * address that named the mirror, or a thing in it, opens the same thing
 * there. An item, a record, and a document that moved are found by what
 * they are (`resolve.ts`, `documents.ts`); this answers for the space
 * itself, its lists, its dashboards, and its settings.
 */
import { accessibleWorkspaces, workspaceBySlug, type AccessibleWorkspace, type WorkspaceRow } from '../authz.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { DASHBOARDS, OVERVIEW } from '../dashboards/model.ts';
import { dashboardAt } from '../dashboards/repo.ts';
import { kindNamed, kindSlug } from '../tracking/kinds.ts';
import type { Address } from '../text/address.ts';

export interface Folded {
  readonly from: WorkspaceRow;
  readonly into: AccessibleWorkspace;
}

/** The archived mirror at a slug, and the space its work moved into, for a caller that space lets in. */
export async function foldedSpace(db: Db, p: Principal, slug: string): Promise<Folded | undefined> {
  const from = await workspaceBySlug(db, p.orgId, slug);
  if (!from?.disabled_at || !from.folded_into) return undefined;
  const into = (await accessibleWorkspaces(db, p)).find((w) => w.id === from.folded_into);
  return into && { from, into };
}

/** The slug a list of the mirror has in the team's space, its own or that of the one it joined. */
async function listNow(db: Db, f: Folded, slug: string): Promise<string | undefined> {
  const kind = await kindNamed(db, f.from.org_id, `${f.from.slug}/${slug}`);
  return kind?.workspace_id === f.into.id ? kindSlug(kind) : undefined;
}

/** The slug a dashboard of the mirror has in the team's space: under the mirror's name where its own was taken. */
async function dashboardNow(db: Db, f: Folded, slug: string): Promise<string> {
  const own = `${f.from.slug}-${slug}`;
  return (await dashboardAt(db, f.into.id, own)) ? own : slug;
}

/** An address in the text space as it reads in the team's space, or as it was given when it names no archived mirror. */
export async function foldedAddress(db: Db, p: Principal, a: Address): Promise<Address> {
  if (!('workspace' in a) || !a.workspace) return a;
  const f = await foldedSpace(db, p, a.workspace);
  if (!f) return a;
  if (a.kind === 'dashboard') return { ...a, workspace: f.into.slug, slug: await dashboardNow(db, f, a.slug) };
  if (a.kind === 'document' || a.kind === 'page') {
    // A document that moved is found by its old address; the file of a list that joined another is that list's.
    const list = await listNow(db, f, a.document);
    return list ? { ...a, workspace: f.into.slug, document: list } : a;
  }
  return { ...a, workspace: f.into.slug };
}

/** The path and query that open, in the team's space, what these opened in the mirror; undefined where nothing stands in for it. */
export async function foldedPath(db: Db, p: Principal, url: URL, slug: string): Promise<string | undefined> {
  const f = await foldedSpace(db, p, slug);
  const parts = url.pathname.split('/').map(decodeURIComponent);
  const at = parts.indexOf(slug);
  // What a mirror is asked of its tracker is answered by no other space.
  if (!f || at < 0 || parts[at + 1] === 'mirror') return undefined;
  const api = parts[1] === 'api';
  parts[at] = f.into.slug;
  const one = parts[at + 1] === (api ? 'documents' : undefined) ? at + 2 : at + 1;
  if (parts[at + 1] === DASHBOARDS) {
    if (parts[at + 2]) parts[at + 2] = await dashboardNow(db, f, parts[at + 2]!);
  } else if (parts[one]) parts[one] = (await listNow(db, f, parts[one]!)) ?? parts[one]!;
  const query = new URLSearchParams(url.search);
  const kind = query.get('kind');
  if (kind) query.set('kind', (await listNow(db, f, kind.slice(kind.indexOf('/') + 1))) ?? kind);
  // The space's own page is its Overview, and the mirror's is a dashboard there now.
  const overview = !api && parts[1] === 'w' && !parts[at + 1] && !query.size && (await dashboardAt(db, f.into.id, `${f.from.slug}-${OVERVIEW}`)) ? `/${DASHBOARDS}/${encodeURIComponent(`${f.from.slug}-${OVERVIEW}`)}` : '';
  return `${parts.map(encodeURIComponent).join('/')}${overview}${query.size ? `?${query}` : ''}`;
}
