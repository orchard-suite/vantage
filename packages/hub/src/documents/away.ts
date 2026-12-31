/**
 * The other documents a version's pages and decks name (VAN-3040), read
 * as a render thread needs them: each one's head text and the files its
 * own pictures and pages are drawn from. A slug names a document of its
 * own workspace, or one that was renamed from it there. A page may link a
 * view of another workspace as `workspace/document` (VANW-910): that
 * document is read only to check the link, and only when anyone with
 * access to its workspace may open it; a page never draws or names what
 * another workspace holds.
 */
import { assetRefs } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { readEachAttachments, type Attachment } from './assets.ts';
import { loadStored, type ImportMap } from './model.ts';
import { documentsBySlug, versionsById, type DocumentRow } from './repo.ts';
import type { Db } from '../db/db.ts';
import { documentMovedTo } from '../identity/resolve.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** One other document as a render thread reads it. */
export interface AwayData {
  /** The hash of the head version read, so a render that read it is drawn again when it moves. */
  readonly version: string;
  readonly yaml: string;
  readonly imports: ImportMap;
  /** The files its views and pages are drawn from, by path: pictures its YAML names and its pages' Markdown. */
  readonly files: Readonly<Record<string, Uint8Array>>;
  readonly attachments: readonly Attachment[];
  /** Changes when any of those files does. */
  readonly key: string;
}

/** `[[map>`, `node:map>`, `view:map>`: a reference into another document, as a page or a slide writes it; `beside: map>` is the picture a page walks (VAN-3110). */
const MENTION = /(?:\[\[|\b(?:node|view):|\bbeside:[ \t]*["']?)((?:[a-z0-9][a-z0-9-]*\/)?[a-z0-9][a-z0-9-]*)>/gi;

/** The docs contract of a document's text: `docs:` and the lines under it. */
const CONTRACT_BLOCK = /^docs:.*(?:\n(?:[ \t]+.*|[ \t]*))*/m;
/** A page the contract asks for in another document, as `document>page`. */
const ASKED = /(?:^|[\s\["',-])([a-z0-9][a-z0-9-]*)>[a-z0-9]/gi;

/** The slugs of the other documents a version's pages and decks name, and of those its docs contract asks a page of. */
export function awaySlugs(yaml: string, files: Readonly<Record<string, Uint8Array>>): string[] {
  const out = new Set<string>();
  const scan = (text: string): void => {
    for (const m of text.matchAll(MENTION)) out.add(m[1]!.toLowerCase());
  };
  // A short page or deck may sit in the YAML as `text:`.
  scan(yaml);
  for (const m of (CONTRACT_BLOCK.exec(yaml)?.[0] ?? '').matchAll(ASKED)) out.add(m[1]!.toLowerCase());
  for (const [path, bytes] of Object.entries(files)) if (/\.md$/i.test(path)) scan(new TextDecoder().decode(bytes));
  return [...out].sort();
}

/** A docs contract at the top of a document's text. */
const CONTRACT = /^docs:/m;

/**
 * The documents whose pages this one reads, by slug (VAN-3110): those
 * that walk its pictures, which a copy of it carries, and, when its text
 * holds a docs contract, every one that names it, since the contract
 * counts their pages.
 */
export async function readerSlugs(ctx: AppContext, scope: { workspaceId: string; self?: string | undefined; yaml: string }): Promise<string[]> {
  if (scope.self === undefined) return [];
  const rows = await ctx.db.query<{ slug: string }>(
    `select distinct r.slug from links l join documents d on d.id = l.target_id join documents r on r.id = l.source_id
       where l.source_kind = 'document' and l.rel in ('box', 'link', 'figure', 'beside') and d.workspace_id = $1 and d.slug = $2 and r.workspace_id = $1 and ($3 or l.rel = 'beside') order by r.slug`,
    [scope.workspaceId, scope.self, CONTRACT.test(scope.yaml)],
  );
  return rows.map((r) => r.slug);
}

/** The document each slug names in a workspace, or the one renamed from it, by the slug as named; read in two statements, and one more for each slug no document holds. A `workspace/document` names one of another workspace (VANW-910). */
export async function namedDocuments(db: Db, orgId: string, workspaceId: string, slugs: readonly string[]): Promise<Map<string, DocumentRow>> {
  const elsewhere = slugs.filter((s) => s.includes('/'));
  const out = elsewhere.length ? await elsewhereDocuments(db, orgId, elsewhere) : new Map<string, DocumentRow>();
  slugs = slugs.filter((s) => !s.includes('/'));
  const held = await documentsBySlug(db, workspaceId, slugs);
  let here: string | undefined;
  const now = new Map<string, string>();
  for (const slug of slugs) {
    if (held.has(slug)) {
      now.set(slug, slug);
      continue;
    }
    // A document renamed in its workspace is followed; one that moved to another is named there now.
    const [ws, moved] = (await documentMovedTo(db, orgId, workspaceId, slug))?.split('/') ?? [];
    if (!moved) continue;
    here ??= (await workspaceById(db, workspaceId))?.slug;
    if (ws === here) now.set(slug, moved);
  }
  const renamed = [...new Set(now.values())].filter((s) => !held.has(s));
  for (const [slug, doc] of await documentsBySlug(db, workspaceId, renamed)) held.set(slug, doc);
  for (const [slug, at] of now) {
    const doc = held.get(at);
    if (doc) out.set(slug, doc);
  }
  return out;
}

/**
 * Documents of other workspaces by `workspace/document`, following a
 * rename or a move there, each only when anyone its workspace lets in may
 * open it: never in a restricted or disabled workspace, and never one a
 * restriction narrows.
 */
async function elsewhereDocuments(db: Db, orgId: string, addresses: readonly string[]): Promise<Map<string, DocumentRow>> {
  const out = new Map<string, DocumentRow>();
  for (const address of addresses) {
    const [wsSlug, slug] = address.split('/');
    const ws = (await db.query<{ id: string; slug: string }>("select id, slug from workspaces where org_id = $1 and slug = $2 and disabled_at is null and coalesce(level, '') <> 'restricted'", [orgId, wsSlug]))[0];
    if (!ws || !slug) continue;
    const doc = (await documentsBySlug(db, ws.id, [slug])).get(slug) ?? (await followed(db, orgId, ws.id, slug));
    if (!doc) continue;
    const hidden = (await db.query<{ h: boolean }>("select document_hidden($1, '', '{}'::text[], null) as h", [doc.id]))[0]?.h === true;
    if (!hidden) out.set(address, doc);
  }
  return out;
}

/** The document a slug of a workspace was renamed or moved from, wherever it is now. */
async function followed(db: Db, orgId: string, workspaceId: string, slug: string): Promise<DocumentRow | undefined> {
  const to = await documentMovedTo(db, orgId, workspaceId, slug);
  const [wsSlug, now] = to?.split('/') ?? [];
  if (!wsSlug || !now) return undefined;
  const ws = (await db.query<{ id: string }>("select id from workspaces where org_id = $1 and slug = $2 and disabled_at is null and coalesce(level, '') <> 'restricted'", [orgId, wsSlug]))[0];
  return ws ? (await documentsBySlug(db, ws.id, [now])).get(now) : undefined;
}

/** Every other document a version names, by the slug it was named with; one that is not there is left out, and the check says so. However many it names, they are read in a few statements and their files together. */
export async function awayInputs(ctx: AppContext, scope: { orgId: string; workspaceId: string; self?: string | undefined; yaml: string; files: Readonly<Record<string, Uint8Array>>; readers?: readonly string[] }): Promise<Record<string, AwayData>> {
  const slugs = [...new Set([...awaySlugs(scope.yaml, scope.files), ...(scope.readers ?? [])])].filter((slug) => slug !== scope.self);
  if (!slugs.length) return {};
  const docs = await namedDocuments(ctx.db, scope.orgId, scope.workspaceId, slugs);
  const heads = await versionsById(ctx.db, [...docs.values()].flatMap((d) => (d.head_version_id ? [d.head_version_id] : [])));
  const named = slugs.flatMap((slug) => {
    const doc = docs.get(slug);
    const head = doc?.head_version_id ? heads.get(doc.head_version_id) : undefined;
    if (!head) return [];
    const model = loadStored(head.yaml, head.imports).model;
    const needed = new Set(model ? assetRefs(model) : []);
    return [{ slug, head, attachments: head.attachments.filter((a) => needed.has(a.path)) }];
  });
  const files = await readEachAttachments(ctx, scope.orgId, named.map((n) => n.attachments));
  const out: Record<string, AwayData> = {};
  named.forEach(({ slug, head, attachments }, i) => {
    out[slug] = { version: head.hash, yaml: head.yaml, imports: head.imports, files: files[i]!, attachments, key: attachments.map((a) => `${a.path}=${a.hash}`).join(',') };
  });
  if (named.length) ctx.log.debug('away.read', { workspaceId: scope.workspaceId, documents: named.map((n) => n.slug) });
  return out;
}
