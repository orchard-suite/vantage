/**
 * Access narrows inside a workspace (VAN-2012). The workspace grant stays
 * the base; a restriction keeps a folder, a document, a page, or a section
 * to the people and teams it names. Everyone else finds no trace of it.
 * A sensitive mark keeps a thing out of every bundle (VAN-3049), which
 * withholds it and says so. Both are judged on every read, so a change
 * takes effect at once.
 *
 * A thing is named the way a reader names it: a workspace, a folder by its
 * path (`workspace` with `folder: "Plans / 2027"`), `workspace/document`,
 * `workspace/document/pages/x.md`, or `workspace/document/pages/x.md#heading`.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { once } from '../load/loader.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { FOLDER_SEP, folderPaths, foldersOf } from '../documents/folders.ts';
import { documentById, documentBySlug, type DocumentRow } from '../documents/repo.ts';
import { thingAt } from '../identity/things.ts';
import { queueIndex } from '../indexing/feed.ts';
import { enqueueDraw } from '../worker/jobs.ts';
import { narrowingOf, type Narrowing } from './narrow.ts';

export type RestrictKind = 'folder' | 'document' | 'page' | 'section';
export type MarkKind = 'workspace' | RestrictKind;

/** A reader a restriction names: a person by their user id, or a team. */
export interface NamedReader {
  readonly kind: 'user' | 'team';
  readonly id: string;
}

/** What a reader asked to narrow or mark, resolved to the row that holds it. */
export interface Target {
  readonly kind: MarkKind;
  readonly id: string;
  readonly workspace: AccessibleWorkspace;
  /** How a person names it, for answers and the audit. */
  readonly label: string;
}

/** Where the target is, as a reader names it. */
export interface TargetName {
  /** `workspace`, `workspace/document`, `workspace/document/pages/x.md`, or with `#heading`. */
  readonly address: string;
  /** A folder's names from the top, `Plans / 2027`, in the workspace the address names. */
  readonly folder?: string | undefined;
}

/** Finds the thing a reader names, in a workspace they author. */
export async function resolveTarget(ctx: AppContext, p: Principal, name: TargetName): Promise<Target> {
  const [path, heading] = splitOnce(name.address.trim(), '#');
  const parts = path.split('/').filter(Boolean);
  const wsSlug = parts[0];
  if (!wsSlug) throw badRequest('name a workspace, a document, a page, or a section');
  const workspace = await requireWorkspace(ctx.db, p, wsSlug, 'author');
  if (name.folder !== undefined) {
    if (parts.length > 1 || heading !== undefined) throw badRequest('a folder is named by its workspace (address) and its path (folder) alone');
    const folders = await foldersOf(ctx.db, workspace.id);
    const want = name.folder.split(FOLDER_SEP.trim()).map((s) => s.trim().toLowerCase()).join('/');
    for (const [id, names] of folderPaths(folders)) if (names.map((s) => s.toLowerCase()).join('/') === want) return { kind: 'folder', id, workspace, label: `${workspace.slug} folder ${names.join(FOLDER_SEP)}` };
    throw notFound(`folder ${name.folder} in ${workspace.slug}`);
  }
  if (parts.length === 1) {
    if (heading !== undefined) throw badRequest('a section is named on a page: workspace/document/pages/x.md#heading');
    return { kind: 'workspace', id: workspace.id, workspace, label: workspace.slug };
  }
  // A thing kept from the caller is not there for them to narrow or mark either.
  const doc = await shownDocument(ctx.db, p, workspace.id, parts[1]!);
  if (!doc) throw notFound(`document ${wsSlug}/${parts[1]}`);
  const n = await readerNarrowing(ctx.db, p, doc);
  const docLabel = `${workspace.slug}/${doc.slug}`;
  if (parts.length === 2) {
    if (heading !== undefined) throw badRequest('a section is named on a page: workspace/document/pages/x.md#heading');
    return { kind: 'document', id: doc.id, workspace, label: docLabel };
  }
  const pagePath = parts.slice(2).join('/');
  const page = await thingAt(ctx.db, p.orgId, ['page'], doc.id, pagePath);
  if (!page || page.thing.deleted_at || n?.pages.has(pagePath)) throw notFound(`page ${docLabel}/${pagePath}`);
  if (heading === undefined) return { kind: 'page', id: page.thing.id, workspace, label: `${docLabel}/${pagePath}` };
  const section = await thingAt(ctx.db, p.orgId, ['section'], page.thing.id, heading);
  if (!section || section.thing.deleted_at || n?.sections.get(pagePath)?.has(heading)) throw notFound(`section ${docLabel}/${pagePath}#${heading}; name a heading by the anchor its links use`);
  return { kind: 'section', id: section.thing.id, workspace, label: `${docLabel}/${pagePath}#${heading}` };
}

/** The documents a change to a thing's access reaches: it, the document a page or section is in, or every document under a folder. */
async function documentsUnder(db: Db, t: Pick<Target, 'kind' | 'id'>): Promise<string[]> {
  const sql: Record<MarkKind, string> = {
    workspace: 'select id from documents where workspace_id = $1',
    document: 'select id from documents where id = $1',
    page: "select home_id as id from things where id = $1 and kind = 'page'",
    section: "select pg.home_id as id from things s join things pg on pg.id = s.home_id where s.id = $1",
    folder: `with recursive f(id) as (select $1::text union all select c.id from folders c join f on c.parent_id = f.id)
             select d.id from documents d where d.folder_id in (select id from f)`,
  };
  return (await db.query<{ id: string }>(sql[t.kind], [t.id])).map((r) => r.id);
}

/**
 * What every reader shares follows a change at once: the index outside
 * the hub takes each document again, and a document whose pages narrow
 * is drawn again, which writes its search text.
 */
async function refreshAfter(tx: Db, orgId: string, t: Pick<Target, 'kind' | 'id'>): Promise<void> {
  for (const id of await documentsUnder(tx, t)) {
    await queueIndex(tx, orgId, 'document', id);
    if (t.kind === 'page' || t.kind === 'section') await enqueueDraw(tx, { orgId, kind: 'overlay', documentId: id, payload: { reason: 'access changed' } });
  }
}

function splitOnce(s: string, sep: string): [string, string | undefined] {
  const i = s.indexOf(sep);
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 1)];
}

/** Resolves people by email and teams by slug to the readers a restriction keeps. */
export async function namedReaders(db: Db, orgId: string, names: readonly string[]): Promise<NamedReader[]> {
  const out: NamedReader[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (name.startsWith('team:')) {
      const slug = name.slice(5);
      const team = (await db.query<{ id: string }>('select id from teams where org_id = $1 and slug = $2', [orgId, slug]))[0];
      if (!team) throw notFound(`team ${slug}`);
      out.push({ kind: 'team', id: team.id });
      continue;
    }
    const user = (await db.query<{ id: string }>('select id from users where org_id = $1 and lower(email) = lower($2)', [orgId, name]))[0];
    if (!user) throw notFound(`no one signed in here as ${name}; a person is named once they have signed in`);
    out.push({ kind: 'user', id: user.id });
  }
  return out;
}

/**
 * Keeps a folder, document, page, or section to the readers named. The
 * person who sets it is always one of them, so no one restricts a thing
 * away from themselves. Setting it again replaces its readers.
 */
export async function restrict(ctx: AppContext, p: Principal, t: Target, readers: readonly NamedReader[]): Promise<string> {
  if (t.kind === 'workspace') throw badRequest('a workspace narrows by its own members; restrict a folder, a document, a page, or a section in it');
  const all = dedupe([{ kind: 'user', id: p.userId }, ...readers]);
  await ctx.db.transaction(async (tx) => {
    await tx.query(
      `insert into restrictions (org_id, workspace_id, target_kind, target_id, readers, set_by) values ($1, $2, $3, $4, $5, $6)
         on conflict (target_kind, target_id) do update set readers = excluded.readers, set_by = excluded.set_by, set_at = now()`,
      [p.orgId, t.workspace.id, t.kind, t.id, JSON.stringify(all), p.userId],
    );
    await refreshAfter(tx, p.orgId, t);
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'access.restrict', surface: p.surface, target: `workspace:${t.workspace.id}`, details: { kind: t.kind, id: t.id, label: t.label, readers: all.length } });
  });
  return `${t.label} is restricted to ${all.length === 1 ? 'you' : `${all.length} readers`}; everyone else in ${t.workspace.slug} finds no trace of it`;
}

/** Lifts a restriction: the thing opens to the workspace again. */
export async function unrestrict(ctx: AppContext, p: Principal, t: Target): Promise<string> {
  const gone = await ctx.db.transaction(async (tx) => {
    const rows = await tx.query('delete from restrictions where target_kind = $1 and target_id = $2 returning target_id', [t.kind, t.id]);
    if (rows.length) await refreshAfter(tx, p.orgId, t);
    if (rows.length) await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'access.open', surface: p.surface, target: `workspace:${t.workspace.id}`, details: { kind: t.kind, id: t.id, label: t.label } });
    return rows.length > 0;
  });
  return gone ? `${t.label} opens to everyone in ${t.workspace.slug} again` : `${t.label} was not restricted`;
}

/** Marks a thing sensitive, or clears the mark. A bundle never shows a sensitive thing (VAN-2012). */
export async function markSensitive(ctx: AppContext, p: Principal, t: Target, on: boolean): Promise<string> {
  const changed = await ctx.db.transaction(async (tx) => {
    const rows = on
      ? await tx.query('insert into sensitive_marks (org_id, workspace_id, target_kind, target_id, set_by) values ($1, $2, $3, $4, $5) on conflict do nothing returning target_id', [p.orgId, t.workspace.id, t.kind, t.id, p.userId])
      : await tx.query('delete from sensitive_marks where target_kind = $1 and target_id = $2 returning target_id', [t.kind, t.id]);
    if (rows.length) await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: on ? 'access.mark' : 'access.unmark', surface: p.surface, target: `workspace:${t.workspace.id}`, details: { kind: t.kind, id: t.id, label: t.label } });
    return rows.length > 0;
  });
  if (on) return changed ? `${t.label} is marked sensitive; no bundle shows it` : `${t.label} was already marked sensitive`;
  return changed ? `${t.label} is no longer marked sensitive` : `${t.label} was not marked sensitive`;
}

function dedupe(rs: readonly NamedReader[]): NamedReader[] {
  const seen = new Set<string>();
  return rs.filter((r) => !seen.has(`${r.kind}:${r.id}`) && Boolean(seen.add(`${r.kind}:${r.id}`)));
}

/** The FROM item a list, a count, or a search joins once to judge its documents: `spaces` the workspace ids the read covers, `who` and `teams` the reader, `bundle` the one bundle a site's reader holds (VAN-2012, VAN-3089). It names the view `av`. */
export const accessView = (spaces: string, who: string, teams: string, bundle = 'null'): string => `cross join access_view(${spaces}::text[], ${who}, ${teams}::text[], ${bundle}::text) av`;

/** Who a read is for: a person and their teams; or, with `bundle`, the public reading a bundle's site (VAN-3089), whom nothing grants and who holds that bundle alone. */
export type Reader = Pick<Principal, 'userId' | 'teamIds'> & { readonly bundle?: string | undefined };

/** The public, reading one bundle as a site. */
export const bundleReader = (bundleId: string): Reader => ({ userId: '', teamIds: [], bundle: bundleId });

/** The SQL that keeps a hidden document out of a read that joins accessView: `d` is the documents row. */
export const documentShown = (d: string): string => `document_shown(${d}.id, ${d}.workspace_id, ${d}.folder_id, av)`;

/** What a reader may not see in one workspace: documents, pages by document, and sections by document and page. */
export interface Hidden {
  readonly documents: ReadonlySet<string>;
  readonly pages: ReadonlyMap<string, ReadonlySet<string>>;
  readonly sections: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
  /** Sensitive sections a bundle reader sees withheld, by document and page. */
  readonly withheld: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
}

export const NOTHING_HIDDEN: Hidden = { documents: new Set(), pages: new Map(), sections: new Map(), withheld: new Map() };

/** Whether a reader may see a document: false for one restricted away from them, or in a folder that is. */
export async function documentHidden(db: Db, p: Reader, documentId: string): Promise<boolean> {
  const key = `document:hidden\n${documentId}\n${p.userId}\n${[...p.teamIds].sort().join(',')}\n${p.bundle ?? ''}`;
  return once(key, ACCESS_TABLES, async () => (await db.query<{ h: boolean }>('select document_hidden($1, $2, $3::text[], $4::text) as h', [documentId, p.userId, [...p.teamIds], p.bundle ?? null]))[0]?.h === true);
}

/** The tables what a reader may see is decided from (VAN-2012). */
export const ACCESS_TABLES = ['documents', 'folders', 'restrictions', 'bundle_members', 'sensitive_marks', 'things'];

/** What one reader may not see in a workspace, read once a call: what restrictions keep from them, and, for a reader who comes in by a bundle, what no bundle of theirs holds or what is sensitive. A workspace with neither hides nothing. */
export async function hiddenIn(db: Db, p: Reader, workspaceId: string): Promise<Hidden> {
  const who = [p.userId, [...p.teamIds], p.bundle ?? null] as const;
  const rows = await db.query<{ kind: RestrictKind; id: string; readers: NamedReader[] }>('select target_kind as kind, target_id as id, readers from restrictions where workspace_id = $1', [workspaceId]);
  const kept = rows.filter((r) => !r.readers.some((x) => (x.kind === 'user' && x.id === p.userId) || (x.kind === 'team' && p.teamIds.includes(x.id))));
  const through = p.bundle !== undefined || (await db.query<{ b: boolean }>('select exists (select 1 from bundle_members where workspace_id = $1) and not workspace_granted($1, $2, $3::text[]) as b', [workspaceId, p.userId, [...p.teamIds]]))[0]?.b === true;
  if (!kept.length && !through) return NOTHING_HIDDEN;
  const documents = new Set((await db.query<{ id: string }>(`select d.id from documents d ${accessView('array[$1]', '$2', '$3', '$4')} where d.workspace_id = $1 and not ${documentShown('d')}`, [workspaceId, ...who])).map((r) => r.id));
  const pages = new Map<string, Set<string>>();
  const sections = new Map<string, Map<string, Set<string>>>();
  const withheld = new Map<string, Map<string, Set<string>>>();
  const addPage = (doc: string, name: string): void => void pages.set(doc, (pages.get(doc) ?? new Set()).add(name));
  const addSection = (into: Map<string, Map<string, Set<string>>>, doc: string, page: string, anchor: string): void => {
    const byPage = into.get(doc) ?? new Map<string, Set<string>>();
    byPage.set(page, (byPage.get(page) ?? new Set()).add(anchor));
    into.set(doc, byPage);
  };
  const pageIds = kept.filter((r) => r.kind === 'page').map((r) => r.id);
  const sectionIds = kept.filter((r) => r.kind === 'section').map((r) => r.id);
  if (pageIds.length) for (const r of await db.query<{ doc: string; name: string }>('select home_id as doc, name from things where id = any($1::text[]) and deleted_at is null', [pageIds])) addPage(r.doc, r.name);
  if (sectionIds.length) for (const r of await sectionsOf(db, sectionIds)) addSection(sections, r.doc, r.page, r.anchor);
  if (through) {
    // A document a bundle holds only by some of its pages shows those pages alone (VAN-3049).
    const partial = await db.query<{ doc: string; name: string }>(
      `select t.home_id as doc, t.name from things t join documents d on d.id = t.home_id ${accessView('array[$1]', '$2', '$3', '$4')}
        where d.workspace_id = $1 and t.kind = 'page' and t.deleted_at is null
          and ${documentShown('d')} and not document_held_whole(d.id, d.workspace_id, d.folder_id, av) and not av.held_pages ? t.id`,
      [workspaceId, ...who],
    );
    for (const r of partial) addPage(r.doc, r.name);
    // A bundle never shows what is marked sensitive: a page goes, a section is withheld and says so (VAN-2012).
    for (const r of await db.query<{ doc: string; name: string }>("select t.home_id as doc, t.name from sensitive_marks m join things t on t.id = m.target_id where m.workspace_id = $1 and m.target_kind = 'page' and t.deleted_at is null", [workspaceId])) addPage(r.doc, r.name);
    const marked = (await db.query<{ id: string }>("select target_id as id from sensitive_marks where workspace_id = $1 and target_kind = 'section'", [workspaceId])).map((r) => r.id);
    if (marked.length) for (const r of await sectionsOf(db, marked)) addSection(withheld, r.doc, r.page, r.anchor);
  }
  return { documents, pages, sections, withheld };
}

async function sectionsOf(db: Db, ids: readonly string[]): Promise<{ doc: string; page: string; anchor: string }[]> {
  return db.query(
    `select pg.home_id as doc, pg.name as page, s.name as anchor from things s join things pg on pg.id = s.home_id
      where s.id = any($1::text[]) and s.deleted_at is null and pg.kind = 'page'`,
    [ids],
  );
}

/** The restrictions and marks in a workspace, as lines its authors read. */
export async function accessLines(db: Db, orgId: string, workspaceId: string): Promise<string[]> {
  const rows = await db.query<{ what: 'restricted' | 'sensitive'; kind: MarkKind; id: string; readers: NamedReader[] | null }>(
    `select 'restricted' as what, target_kind as kind, target_id as id, readers from restrictions where workspace_id = $1
     union all select 'sensitive', target_kind, target_id, null from sensitive_marks where workspace_id = $1 order by 1, 2`,
    [workspaceId],
  );
  if (!rows.length) return [];
  const folders = folderPaths(await foldersOf(db, workspaceId));
  const things = new Map((await db.query<{ id: string; address: string }>(
    `select s.id, coalesce(d.slug || '/' || pg.name || '#' || s.name, d2.slug || '/' || s.name, d3.slug) as address
       from things s left join things pg on pg.id = s.home_id and s.kind = 'section'
       left join documents d on d.id = pg.home_id
       left join documents d2 on d2.id = s.home_id and s.kind = 'page'
       left join documents d3 on d3.id = s.id and s.kind = 'document'
      where s.org_id = $1 and s.id = any($2::text[])`,
    [orgId, rows.map((r) => r.id)],
  )).map((r) => [r.id, r.address]));
  return rows.map((r) => {
    const name = r.kind === 'workspace' ? 'the whole workspace' : r.kind === 'folder' ? `folder ${(folders.get(r.id) ?? ['?']).join(FOLDER_SEP)}` : (things.get(r.id) ?? r.id);
    return r.what === 'restricted' ? `restricted: ${name} (${r.readers?.length ?? 0} readers)` : `sensitive: ${name}`;
  });
}

/** The document at a slug as a reader may see it: one restricted away from them is not there (VAN-2012). */
export async function shownDocument(db: Db, p: Reader, workspaceId: string, slug: string): Promise<DocumentRow | undefined> {
  const d = await documentBySlug(db, workspaceId, slug);
  return d && !(await documentHidden(db, p, d.id)) ? d : undefined;
}

/** The document by id as a reader may see it. */
export async function shownDocumentById(db: Db, p: Reader, id: string): Promise<DocumentRow | undefined> {
  const d = await documentById(db, id);
  return d && !(await documentHidden(db, p, d.id)) ? d : undefined;
}

/** What one reader may not see of one document's pages, or undefined when they may see it all. */
export async function readerNarrowing(db: Db, p: Reader, doc: Pick<DocumentRow, 'id' | 'workspace_id'>): Promise<Narrowing | undefined> {
  return narrowingOf(await hiddenIn(db, p, doc.workspace_id), doc.id);
}

/** No one: what everyone may read, for a store every reader of the workspace shares (search, the index). */
export const NO_ONE: Pick<Principal, 'userId' | 'teamIds'> = { userId: '', teamIds: [] };

/**
 * A save keeps what its writer cannot see. A writer who reads a document
 * narrowed must not save that reading back over the whole: a page kept
 * from them, or one with sections kept from them, stays as it is, and
 * where a page is kept from them the document's own text does too.
 */
export async function refuseHiddenChange(db: Db, p: Pick<Principal, 'userId' | 'teamIds'>, doc: Pick<DocumentRow, 'id' | 'workspace_id'>, head: { readonly yaml: string; readonly attachments: readonly { path: string; hash: string }[] }, next: { readonly yaml: string; readonly attachments: readonly { path: string; hash: string }[] }): Promise<void> {
  const n = await readerNarrowing(db, p, doc);
  if (!n) return;
  if (n.pages.size && next.yaml !== head.yaml) throw forbidden('a page of this document is restricted to others, so its text changes only by the people that page names (VAN-2012); change its pages instead');
  const was = new Map(head.attachments.map((a) => [a.path, a.hash]));
  const now = new Map(next.attachments.map((a) => [a.path, a.hash]));
  for (const page of [...n.sections.keys()]) if (was.get(page) !== now.get(page)) throw forbidden(`${page} has sections restricted to others, so it changes only by the people they name (VAN-2012)`);
  for (const page of n.pages) if (was.get(page) !== now.get(page)) throw notFound('page');
}
