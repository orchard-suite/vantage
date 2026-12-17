/**
 * A Confluence mirror keeps its space's tree (VAN-3202). Every run's tree
 * says where each page and folder sits; the hub keeps one row for each in
 * `workspace_mirror_pages` and makes the workspace match: a Confluence
 * folder, and a page with children, becomes a folder of its own name that
 * holds the page's own document first and its children after, in
 * Confluence's order (VAN-3046); the home page's document sits at the top,
 * and its children beside it. Every page gets its document as soon as the
 * tree names it, so a link to it always lands, even before its text
 * arrives. A page a rule makes an item gets no document. A restricted page
 * gets nothing (VAN-2033), and one that was carried before it was
 * restricted has its text taken out. A page gone from Confluence stays as
 * it was. A page no rule makes an item any more, such as one that pages
 * came to sit under, gets its document; the item it was stays, for a
 * person to discard (VAN-3109), and the run says so.
 */
import { parse, stringify } from 'yaml';
import type { Wiki, WikiNode } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { saveDocument } from '../documents/save.ts';
import { documentById, headVersion, type VersionRow } from '../documents/repo.ts';
import { incomingFiles, pageFiles } from '../documents/pages.ts';
import type { SourceRow } from './repo.ts';
import type { MirrorRow } from './mirror.ts';
import type { TrackerPeople } from '../tracking/tracker-people.ts';
import { ruleFor, type WikiRule } from './wiki-map.ts';

/** What the hub keeps of one page or folder of a mirrored space. */
export interface PageRow {
  readonly page_id: string;
  readonly kind: 'page' | 'folder';
  readonly parent_id: string | null;
  readonly place: number | null;
  readonly title: string;
  readonly url: string;
  readonly restricted: boolean;
  readonly version: number | null;
  readonly document_id: string | null;
  readonly folder_id: string | null;
  readonly item_id: string | null;
  readonly masked: number;
  /** Why the hub could not save the page's last text, which its connector reads again; null when it owes nothing. */
  readonly unsaved: string | null;
}

/** One run of a Confluence mirror's writer. */
export interface WikiRun {
  readonly ctx: AppContext;
  readonly m: MirrorRow;
  readonly source: SourceRow;
  readonly rules: readonly WikiRule[];
  /** The hub person a Confluence account is, found as the Jira mirror finds one (VAN-3090). */
  readonly people: TrackerPeople;
}

/**
 * Whose work a save of a page's document is: a Confluence version's
 * author, at its time, or `carry` for the mirror's own housekeeping (a
 * rename, a restriction, links that follow), which keeps the credit and the
 * time of the version it builds on (VAN-3185). Never the person who set up
 * the mirror.
 */
export type PageCredit = 'carry' | { readonly userId: string | null; readonly at?: string };

/** The one page a mirrored page's document holds. */
export const PAGE_FILE = 'pages/page.md';

export const pageRows = async (db: Db, workspaceId: string): Promise<Map<string, PageRow>> => new Map((await db.query<PageRow>('select * from workspace_mirror_pages where workspace_id = $1', [workspaceId])).map((r) => [r.page_id, r]));

/** The rows as the tree's nodes, for matching a page against the mapping's rules. */
export const nodesOf = (rows: ReadonlyMap<string, PageRow>): Map<string, WikiNode> => new Map([...rows.values()].map((r) => [r.page_id, { id: r.page_id, kind: r.kind, title: r.title, url: r.url, ...(r.parent_id ? { parent: r.parent_id } : {}), ...(r.restricted ? { restricted: true as const } : {}) }]));

/** A mirrored page's document: its title, its one page, and the files it keeps that no picture shows. */
export function pageYaml(title: string, artifacts: readonly { file: string; title: string }[] = []): string {
  return stringify({ title, views: [{ id: 'page', kind: 'doc', title, file: PAGE_FILE }], ...(artifacts.length ? { artifacts: artifacts.map((a) => ({ file: a.file, title: a.title })) } : {}) });
}

/**
 * Saves a page's document as the mirror's connector: a new one when
 * `documentId` is undefined. A save that changes nothing, of the version
 * the head was written from, credits the head to `by` in place, so a read
 * of every page credits what earlier runs wrote without a second version.
 */
export async function savePage(w: WikiRun, documentId: string | undefined, yaml: string, files: Readonly<Record<string, Uint8Array>> | undefined, message: string, by: PageCredit): Promise<string> {
  const headAt = by === 'carry' && documentId ? (await w.ctx.db.query<{ at: Date }>('select v.created_at as at from documents d join versions v on v.id = d.head_version_id where d.id = $1', [documentId]))[0]?.at : undefined;
  const who = by === 'carry' ? { authorUserId: w.m.started_by, credit: 'carry' as const, ...(headAt ? { at: headAt.toISOString() } : {}) } : { authorUserId: by.userId, ...(by.at ? { at: by.at } : {}) };
  const r = await saveDocument(w.ctx, { orgId: w.m.org_id, workspaceId: w.m.workspace_id, documentId, yaml, ...(files ? { files: incomingFiles(w.ctx, w.m.org_id, files) } : {}), ...who, who: `connector:${w.source.id}`, surface: 'worker', message });
  if (r.status === 'conflict') throw new Error(`${r.document.slug} changed while the mirror wrote it`);
  if (r.status === 'unchanged' && by !== 'carry' && r.version.message === message) await creditHead(w, r.version, by.userId, by.at);
  return r.document.id;
}

/**
 * Credits a head the mirror wrote earlier to its Confluence writer, at the
 * version's time: the versions before it that the hub wrote later than
 * that are moved back to it, so the history keeps its order.
 */
async function creditHead(w: WikiRun, head: Pick<VersionRow, 'id' | 'document_id' | 'credit_user_id' | 'author_user_id' | 'created_at'>, userId: string | null, at: string | undefined): Promise<void> {
  const when = at && Date.parse(at) < Date.now() ? new Date(at) : head.created_at;
  if (head.credit_user_id === userId && head.author_user_id === userId && head.created_at.getTime() === when.getTime()) return;
  await w.ctx.db.transaction(async (tx) => {
    await tx.query('update versions set created_at = $2 where document_id = $1 and created_at > $2 and id <> $3', [head.document_id, when, head.id]);
    await tx.query('update versions set author_user_id = $2, credit_user_id = $2, created_at = $3 where id = $1', [head.id, userId, when]);
  });
}

/** The files a page's document keeps that no picture shows, as its YAML lists them. */
export function artifactsOf(yaml: string): { file: string; title: string }[] {
  const listed = (parse(yaml) as { artifacts?: { file?: unknown; title?: unknown }[] } | null)?.artifacts ?? [];
  return listed.flatMap((a) => (typeof a.file === 'string' ? [{ file: a.file, title: typeof a.title === 'string' ? a.title : a.file }] : []));
}

const waiting = (n: WikiNode): string => `# ${n.title}\n\n_This page's text has not come across from [Confluence](${n.url}) yet._\n`;
const RESTRICTED = (url: string): string => `_This page is restricted in [Confluence](${url}), so its text is not kept here._\n`;

/** Each node's place among its siblings: Confluence's order, then the title, numbered from 1. */
function ranks(nodes: readonly WikiNode[], parentOf: (n: WikiNode) => string): Map<string, number> {
  const groups = new Map<string, WikiNode[]>();
  for (const n of nodes) groups.set(parentOf(n), [...(groups.get(parentOf(n)) ?? []), n]);
  const out = new Map<string, number>();
  for (const g of groups.values()) {
    g.sort((a, b) => (a.place ?? Number.MAX_SAFE_INTEGER) - (b.place ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title));
    g.forEach((n, i) => out.set(n.id, i + 1));
  }
  return out;
}

/** The node's depth below the top, so parents are made before their children. */
function depthOf(n: WikiNode, byId: ReadonlyMap<string, WikiNode>): number {
  let d = 0;
  for (let at = n.parent ? byId.get(n.parent) : undefined, seen = new Set([n.id]); at && !seen.has(at.id); at = at.parent ? byId.get(at.parent) : undefined) {
    seen.add(at.id);
    d++;
  }
  return d;
}

/** A folder's name among its siblings: its title, or with its Confluence id when another folder there holds that title. */
async function freeName(db: Db, w: WikiRun, parent: string | null, title: string, self: string | null, id: string): Promise<string> {
  const name = title.trim() || id;
  const taken = await db.query("select 1 as x from folders where workspace_id = $1 and coalesce(parent_id, '') = coalesce($2, '') and lower(name) = lower($3) and id <> coalesce($4, '')", [w.m.workspace_id, parent, name, self]);
  return taken.length ? `${name} (${id})` : name;
}

/** The folder a node is kept as, made or moved to match the tree. */
async function keepFolder(w: WikiRun, n: WikiNode, row: PageRow | undefined, parent: string | null, place: number): Promise<string> {
  const db = w.ctx.db;
  const had = row?.folder_id ? (await db.query<{ id: string; name: string; parent_id: string | null; place: number | null }>('select id, name, parent_id, place from folders where id = $1', [row.folder_id]))[0] : undefined;
  if (had) {
    const name = had.name === n.title || had.name === `${n.title} (${n.id})` ? had.name : await freeName(db, w, parent, n.title, had.id, n.id);
    if (name !== had.name || parent !== had.parent_id || place !== had.place) await db.query('update folders set name = $2, parent_id = $3, place = $4 where id = $1', [had.id, name, parent, place]);
    return had.id;
  }
  const id = randomId();
  const name = await freeName(db, w, parent, n.title, null, n.id);
  await db.query('insert into folders (id, org_id, workspace_id, parent_id, name, place) values ($1, $2, $3, $4, $5, $6)', [id, w.m.org_id, w.m.workspace_id, parent, name, place]);
  await audit(db, w.ctx.log, { orgId: w.m.org_id, who: `connector:${w.source.id}`, what: 'folder.create', surface: 'worker', target: `workspace:${w.m.workspace_id}`, details: { folderId: id, name, ...(parent !== null ? { parent } : {}) } });
  return id;
}

export interface TreeKept {
  readonly folders: number;
  readonly made: number;
  readonly restricted: number;
  /** What a person should know: the items of pages that are pages again. */
  readonly lines: readonly string[];
}

/** Makes the workspace's folders and documents match the space's tree, and keeps each node's row. */
export async function keepTree(w: WikiRun, wiki: Wiki): Promise<TreeKept> {
  const tree = wiki.tree ?? [];
  const db = w.ctx.db;
  const ws = w.m.workspace_id;
  const rows = await pageRows(db, ws);
  const byId = new Map(tree.map((n) => [n.id, n]));
  const home = wiki.space.home;
  const open = tree.filter((n) => !n.restricted);
  const kids = new Set(open.map((n) => n.parent).filter((x): x is string => x !== undefined));
  const atTop = (n: WikiNode): boolean => !n.parent || n.parent === home || !byId.has(n.parent);
  const ranked = ranks(open.filter((n) => n.id !== home), (n) => (atTop(n) ? '' : n.parent!));
  const needsFolder = (n: WikiNode): boolean => n.id !== home && (n.kind === 'folder' || kids.has(n.id));
  const folderOf = new Map<string, string>();
  let folders = 0;
  let made = 0;
  const unruled: string[] = [];
  for (const n of [...tree].sort((a, b) => depthOf(a, byId) - depthOf(b, byId))) {
    const row = rows.get(n.id);
    const parentFolder = atTop(n) ? null : (folderOf.get(n.parent!) ?? null);
    const place = n.id === home ? 0 : (ranked.get(n.id) ?? null);
    let folderId: string | null = null;
    let documentId = row?.document_id ?? null;
    if (n.restricted) {
      // Text carried before the page was restricted comes out (VAN-2033); the document stays, so links to it still land.
      const doc = documentId ? await documentById(db, documentId) : undefined;
      if (doc && row && !row.restricted) await savePage(w, doc.id, pageYaml(row.title || n.id), pageFiles({ [PAGE_FILE]: RESTRICTED(n.url) }), 'restricted in Confluence (VAN-2033)', 'carry');
    } else {
      if (needsFolder(n)) {
        folderId = await keepFolder(w, n, row, parentFolder, place ?? 0);
        folderOf.set(n.id, folderId);
        folders++;
      }
      if (n.kind === 'page' && !ruleFor(w.rules, n, byId)) {
        if (row?.item_id) unruled.push(n.id);
        const doc = documentId ? await documentById(db, documentId) : undefined;
        if (!doc) {
          documentId = await savePage(w, undefined, pageYaml(n.title || n.id), pageFiles({ [PAGE_FILE]: waiting(n) }), `kept from Confluence page ${n.id}`, { userId: null, ...(n.created ? { at: n.created } : {}) });
          made++;
        } else if (row && row.title !== n.title && row.version !== null) {
          const head = await headVersion(db, doc);
          // A rename moves the document's title; its text and files stay as the head has them.
          if (head) await savePage(w, doc.id, pageYaml(n.title, artifactsOf(head.yaml)), undefined, 'renamed in Confluence', 'carry');
        }
        const inFolder = folderId ?? parentFolder;
        const at = folderId ? 0 : place;
        await db.query('update documents set folder_id = $2, place = $3 where id = $1 and (folder_id is distinct from $2 or place is distinct from $3)', [documentId, inFolder, at]);
      }
    }
    await db.query(
      `insert into workspace_mirror_pages (workspace_id, page_id, kind, parent_id, place, title, url, restricted, document_id, folder_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (workspace_id, page_id) do update set kind = excluded.kind, parent_id = excluded.parent_id, place = excluded.place,
         title = case when excluded.restricted then workspace_mirror_pages.title else excluded.title end, url = excluded.url, restricted = excluded.restricted,
         document_id = coalesce(excluded.document_id, workspace_mirror_pages.document_id), folder_id = coalesce(excluded.folder_id, workspace_mirror_pages.folder_id),
         version = case when excluded.restricted then null else workspace_mirror_pages.version end`,
      [ws, n.id, n.kind, n.parent ?? null, n.place ?? null, n.title, n.url, n.restricted === true, documentId, folderId],
    );
  }
  // A page that is a page again lets go of its item, so links to it reach its document.
  const left = unruled.length ? await db.query<{ key: string; title: string }>('update workspace_mirror_pages p set item_id = null from item_rows i where p.workspace_id = $1 and p.page_id = any($2::text[]) and i.id = p.item_id returning i.key, p.title', [ws, unruled]) : [];
  const lines = left.map((l) => `${l.title}: no rule makes it an item now, so it is a page again; its item ${l.key} stays until a person discards it`);
  return { folders, made, restricted: tree.length - open.length, lines };
}
