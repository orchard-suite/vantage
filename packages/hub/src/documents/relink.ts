/**
 * After a document moves to another workspace, the links that named it
 * follow it (VANW-910). A page of its old workspace linked it as
 * `document>view`; it now links `workspace/document>view`. Its own pages
 * linked their old neighbours the same way, and now name their workspace.
 * A page only links a view of another workspace: a box it named, a
 * picture it drew, or a picture it walked beside cannot follow, so each
 * one is listed for its author instead. Each document rewritten saves one
 * version, as the mover; one whose save is refused is listed too.
 */
import type { AppContext } from '../context.ts';
import { readAttachments } from './assets.ts';
import { incomingFiles } from './pages.ts';
import { documentById, headVersion, type DocumentRow } from './repo.ts';
import { isPageLink, pathWritten } from './page-links.ts';
import { saveDocument } from './save.ts';
import type { MoveActor } from './move.ts';

/** What a move did to the links that named the document, and to its own. */
export interface Relinked {
  /** Each document whose links it rewrote, as workspace/document. */
  readonly rewritten: readonly string[];
  /** Each link it could not, as workspace/document#view: what it names, and why. */
  readonly left: readonly string[];
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Rewrites every Markdown link `[words](view:<from>>` in a text to `<to>>`; a picture (`![...](view:...)`) stays as it is. */
export function relinkText(text: string, from: string, to: string): string {
  return text.replace(new RegExp(`(^|[^!])(\\[[^\\]\\n]*\\]\\(view:)${escape(from)}>`, 'g'), `$1$2${to}>`);
}

interface LinkRow {
  readonly source_id: string;
  readonly target_id: string;
  readonly rel: string;
  readonly place_id: string;
  readonly target_ref: string;
  readonly written_as: string;
}

/** One document's links rewritten from one form to another, saved as one version; answers whether it saved. */
async function rewrite(ctx: AppContext, actor: MoveActor, doc: DocumentRow, swaps: readonly { from: string; to: string }[]): Promise<boolean> {
  const head = await headVersion(ctx.db, doc);
  if (!head) return false;
  const apply = (t: string): string => swaps.reduce((s, w) => relinkText(s, w.from, w.to), t);
  const pages = head.attachments.filter((a) => /\.md$/i.test(a.path));
  const files: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(await readAttachments(ctx, doc.org_id, pages))) {
    const was = new TextDecoder().decode(bytes);
    const now = apply(was);
    if (now !== was) files[path] = new TextEncoder().encode(now);
  }
  const yaml = apply(head.yaml);
  if (yaml === head.yaml && !Object.keys(files).length) return false;
  const r = await saveDocument(ctx, {
    orgId: doc.org_id,
    workspaceId: doc.workspace_id,
    documentId: doc.id,
    yaml,
    imports: head.imports,
    files: incomingFiles(ctx, doc.org_id, files),
    message: `links follow a document that moved: ${swaps.map((w) => `${w.from} is ${w.to}`).join(', ')}`,
    expectedVersionId: head.id,
    authorUserId: actor.userId,
    credit: 'carry',
    who: actor.who,
    surface: actor.surface,
  });
  return r.status === 'saved';
}

/** Makes the links that named a moved document, and its own links to its old neighbours, name where each is now. */
export async function relinkMoved(ctx: AppContext, actor: MoveActor, moved: DocumentRow, was: { readonly slug: string; readonly workspace: string }, now: { readonly workspace: string }): Promise<Relinked> {
  const rewritten: string[] = [];
  const left: string[] = [];
  const rows = await ctx.db.query<LinkRow>("select source_id, target_id, rel, place_id, target_ref, written_as from links where source_kind = 'document' and rel in ('box', 'link', 'figure', 'beside') and (target_id = $1 or source_id = $1) and source_id <> target_id", [moved.id]);
  const slugs = new Map((await ctx.db.query<{ id: string; ws: string; slug: string }>('select d.id, w.slug as ws, d.slug from documents d join workspaces w on w.id = d.workspace_id where d.id = any($1::text[])', [[...new Set(rows.flatMap((r) => [r.source_id, r.target_id]))]])).map((d) => [d.id, d]));
  const bySource = new Map<string, LinkRow[]>();
  for (const r of rows) (bySource.get(r.source_id) ?? bySource.set(r.source_id, []).get(r.source_id)!).push(r);
  for (const [sourceId, links] of bySource) {
    const source = slugs.get(sourceId);
    if (!source) continue;
    const swaps = new Map<string, string>();
    for (const l of links) {
      const target = slugs.get(l.target_id);
      if (!target) continue;
      // A link to a page file follows the page inside its space by itself, and never out of it.
      if (isPageLink(l.written_as)) {
        if (target.ws !== source.ws) left.push(`${source.ws}/${source.slug}#${l.place_id}: link ${pathWritten(l.written_as)} (its page is in another space now; link it as view:${target.ws}/${target.slug}>${l.target_ref})`);
        continue;
      }
      const written = l.written_as.slice(0, l.written_as.indexOf('>'));
      // The form that names the target from where the source is now.
      const to = target.ws === source.ws ? target.slug : `${target.ws}/${target.slug}`;
      if (written === to) continue;
      if (l.rel !== 'link' && to.includes('/')) {
        left.push(`${source.ws}/${source.slug}#${l.place_id}: ${l.rel} ${l.written_as} (a page only links a view of another space)`);
        continue;
      }
      swaps.set(written, to);
    }
    if (!swaps.size) continue;
    const doc = await documentById(ctx.db, sourceId);
    const saved = doc ? await rewrite(ctx, actor, doc, [...swaps].map(([from, to]) => ({ from, to }))).catch((err: unknown) => (ctx.log.warn('relink.refused', { documentId: sourceId, error: (err as Error).message }), false)) : false;
    if (saved) rewritten.push(`${source.ws}/${source.slug}`);
    else left.push(`${source.ws}/${source.slug}: its links to ${[...swaps.keys()].join(', ')} (the save that rewrites them was refused; fix them by hand)`);
  }
  ctx.log.info('document.relinked', { documentId: moved.id, from: `${was.workspace}/${was.slug}`, to: now.workspace, rewritten: rewritten.length, left: left.length });
  return { rewritten, left };
}
