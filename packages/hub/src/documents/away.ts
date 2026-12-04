/**
 * The other documents of its workspace a version's pages and decks name
 * (VAN-3040), read as a render thread needs them: each one's head text and
 * the files its own pictures and pages are drawn from. A page in one
 * workspace never reads another workspace: a slug names a document of its
 * own, or a document that was renamed from it.
 */
import { assetRefs } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { readAttachments, type Attachment } from './assets.ts';
import { loadStored, type ImportMap } from './model.ts';
import { documentBySlug, versionById } from './repo.ts';
import { documentMovedTo } from '../identity/resolve.ts';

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
const MENTION = /(?:\[\[|\b(?:node|view):|\bbeside:[ \t]*["']?)([a-z0-9][a-z0-9-]*)>/gi;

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
       where l.source_kind = 'document' and l.rel <> 'cites' and d.workspace_id = $1 and d.slug = $2 and r.workspace_id = $1 and ($3 or l.rel = 'beside') order by r.slug`,
    [scope.workspaceId, scope.self, CONTRACT.test(scope.yaml)],
  );
  return rows.map((r) => r.slug);
}

/** Every other document a version names, by the slug it was named with; one that is not there is left out, and the check says so. */
export async function awayInputs(ctx: AppContext, scope: { orgId: string; workspaceId: string; self?: string | undefined; yaml: string; files: Readonly<Record<string, Uint8Array>>; readers?: readonly string[] }): Promise<Record<string, AwayData>> {
  const out: Record<string, AwayData> = {};
  for (const slug of new Set([...awaySlugs(scope.yaml, scope.files), ...(scope.readers ?? [])])) {
    if (slug === scope.self) continue;
    const moved = (await documentBySlug(ctx.db, scope.workspaceId, slug)) ? undefined : await documentMovedTo(ctx.db, scope.orgId, scope.workspaceId, slug);
    const now = moved?.split('/')[1] ?? slug;
    const doc = await documentBySlug(ctx.db, scope.workspaceId, now);
    const head = doc?.head_version_id ? await versionById(ctx.db, doc.head_version_id) : undefined;
    if (!head) continue;
    const model = loadStored(head.yaml, head.imports).model;
    const needed = new Set(model ? assetRefs(model) : []);
    const attachments = head.attachments.filter((a) => needed.has(a.path));
    out[slug] = { version: head.hash, yaml: head.yaml, imports: head.imports, files: await readAttachments(ctx, scope.orgId, attachments), attachments, key: attachments.map((a) => `${a.path}=${a.hash}`).join(',') };
  }
  if (Object.keys(out).length) ctx.log.debug('away.read', { workspaceId: scope.workspaceId, documents: Object.keys(out) });
  return out;
}
