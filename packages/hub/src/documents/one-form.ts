/**
 * The move to one form per document (VAN-3110), for the documents a hub
 * already holds. A diagram that still carries pages or decks gives each
 * one a document of its own, beside it in the same folder, and keeps its
 * model and its pictures. A diagram at the root of a workspace that
 * holds other documents takes a folder of its own name first, so its
 * pages are not mixed in with theirs. What pointed at a page follows it: an old link
 * by `?view=`, its comments, its reactions, its guest links, and the
 * pages of other documents that named it. A dry run answers the same
 * list and writes nothing. A diagram whose move fails is left as it was.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { WorkspaceRow } from '../authz.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { readAttachments, storeAssets, isArtifact, type Attachment } from './assets.ts';
import { deleteDocument } from './delete.ts';
import type { AwayData } from './away.ts';
import { checkDocument } from './check.ts';
import { editDocument, type EditOperation } from './edit.ts';
import { indexLinks, linkingDocuments } from './links.ts';
import { documentsOf } from './model.ts';
import type { MoveActor } from './move.ts';
import { pageFiles } from './pages.ts';
import { planOneForm, type FormPlan } from './one-form-plan.ts';
import { documentById, headVersion, type DocumentRow, type VersionRow } from './repo.ts';
import { saveDocument } from './save.ts';
import { splitViews } from './split.ts';

export interface FormMove {
  readonly workspace: string;
  readonly document: string;
  /** Each page or deck and the document that holds it now, or would. */
  readonly pieces: readonly { readonly view: string; readonly form: 'pages' | 'deck'; readonly slug: string; readonly name: string }[];
  /** The folder the diagram and its pieces sit in after the move, by name; absent at the root of a workspace. */
  readonly folder?: string;
  /** Pages and decks an imported file holds: the move leaves them, since the import is another file's to change. */
  readonly left: readonly string[];
  /** Other documents whose links to a moved page were rewritten. */
  readonly repointed: readonly string[];
  /** Why this diagram was left as it was. */
  readonly error?: string;
}

export interface FormReport {
  readonly dryRun: boolean;
  readonly moves: readonly FormMove[];
}

type Actor = MoveActor & { readonly principal: Principal };
const isPage = (a: Attachment): boolean => a.path.endsWith('.md');
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every mixed document of the organization, or of one workspace, moved to one form each; a dry run only says what would move. */
export async function oneForm(ctx: AppContext, actor: Actor, opts: { readonly workspace?: string | undefined; readonly dryRun: boolean }): Promise<FormReport> {
  const spaces = await ctx.db.query<WorkspaceRow>(`select * from workspaces where org_id = $1 and disabled_at is null and ($2::text is null or slug = $2) order by slug`, [actor.orgId, opts.workspace ?? null]);
  const moves: FormMove[] = [];
  for (const workspace of spaces) {
    const documents = await ctx.db.query<DocumentRow>('select * from documents where workspace_id = $1 and head_version_id is not null order by slug', [workspace.id]);
    const held = await ctx.db.query<{ name: string }>("select name from thing_aliases where org_id = $1 and kind = 'document' and home_id = $2", [actor.orgId, workspace.id]);
    const taken = new Set([...documents.map((d) => d.slug), ...held.map((h) => h.name)]);
    for (const document of documents) {
      const head = await headVersion(ctx.db, document);
      if (!head || !/kind:\s*["']?(doc|deck)\b/.test(head.yaml + Object.values(head.imports).join('\n'))) continue;
      const pages = await readAttachments(ctx, actor.orgId, head.attachments.filter(isPage));
      const plan = planOneForm({ slug: document.slug, taken, yaml: head.yaml, pages: Object.fromEntries(Object.entries(pages).map(([path, bytes]) => [path, text(bytes)])) });
      const moving = new Set(plan?.pieces.map((p) => p.view));
      const left = documentsOf(head.yaml, head.imports).flatMap((d) => (d.views ?? []).filter((v) => (v.kind === 'doc' || v.kind === 'deck') && !moving.has(v.id)).map((v) => v.id));
      if (!plan) continue;
      for (const p of plan.pieces) taken.add(p.slug);
      const held = (await ctx.db.query<{ name: string | null }>('select f.name from documents d left join folders f on f.id = d.folder_id where d.id = $1', [document.id]))[0]?.name;
      const folder = held ?? (documents.length > 1 ? document.name : undefined);
      const base: FormMove = { workspace: workspace.slug, document: document.slug, pieces: plan.pieces.map((p) => ({ view: p.view, form: p.form, slug: p.slug, name: p.name })), ...(folder !== undefined ? { folder } : {}), left, repointed: [] };
      if (opts.dryRun) {
        moves.push(base);
        continue;
      }
      try {
        moves.push({ ...base, repointed: await moveOne(ctx, actor, { document, workspace }, head, plan, folder) });
      } catch (err) {
        ctx.log.warn('one-form.failed', { documentId: document.id, slug: document.slug, error: (err as Error).message });
        moves.push({ ...base, error: (err as Error).message });
      }
    }
  }
  ctx.log.info('one-form.done', { dryRun: opts.dryRun, workspace: opts.workspace ?? null, documents: moves.length, pieces: moves.reduce((n, m) => n + m.pieces.length, 0), failed: moves.filter((m) => m.error !== undefined).length, by: actor.userId });
  return { dryRun: opts.dryRun, moves };
}

async function moveOne(ctx: AppContext, actor: Actor, source: { readonly document: DocumentRow; readonly workspace: WorkspaceRow }, head: VersionRow, plan: FormPlan, folder: string | undefined): Promise<string[]> {
  const from = source.document;
  const common = { orgId: actor.orgId, workspaceId: source.workspace.id, authorUserId: actor.userId, writer: actor.principal, who: actor.who, surface: actor.surface };
  const carried = head.attachments.filter((a) => !isPage(a) && !isArtifact(a.path));
  const made: DocumentRow[] = [];
  let now = from;
  // The pieces name each other, so each is checked against the rest as they will stand.
  const standing = (skip: string): Record<string, AwayData> => Object.fromEntries(plan.pieces.filter((p) => p.slug !== skip).map((p) => [p.slug, { version: 'together', yaml: p.yaml, imports: {}, files: pageFiles(p.pages), attachments: [], key: '' }]));
  try {
    for (const piece of plan.pieces) {
      const attachments = [...carried, ...(await storeAssets(ctx, actor.orgId, pageFiles(piece.pages)))];
      const saved = await saveDocument(ctx, { ...common, name: piece.name, slug: piece.slug, yaml: piece.yaml, attachments, together: standing(piece.slug), message: `one form: ${piece.view} of ${from.slug}` });
      if (saved.status === 'conflict') throw new Error(`${piece.slug} could not be made`);
      made.push(saved.document);
      if (saved.document.slug !== piece.slug) throw new Error(`${piece.slug} is taken in ${source.workspace.slug}`);
    }
    for (const document of made) await relink(ctx, document);
    const operations: EditOperation[] = [
      ...plan.pieces.map((p) => ({ op: 'remove' as const, path: ['views', p.view] })),
      ...(plan.contract ? [{ op: 'set' as const, path: ['docs', 'pages'], value: plan.contract }] : []),
      ...(plan.evidence ? [plan.evidence.length ? { op: 'set' as const, path: ['evidence'], value: plan.evidence } : { op: 'remove' as const, path: ['evidence'] }] : []),
    ];
    const edited = await editDocument(ctx, { ...common, document: from, operations, expectedVersionId: head.id, message: `one form: ${plan.pieces.map((p) => p.view).join(', ')} moved to documents of their own` });
    if (edited.status === 'conflict') throw new Error(`${from.slug} changed while it moved`);
    now = edited.document;
  } catch (err) {
    for (const document of made) await deleteDocument(ctx, actor, document);
    throw err;
  }
  if (folder !== undefined) await inFolder(ctx, actor, source, folder);
  for (const [i, piece] of plan.pieces.entries()) {
    const to = made[i]!;
    await splitViews(ctx, actor, { document: now, workspace: source.workspace }, [piece.view], { document: to, workspace: source.workspace });
    await ctx.db.transaction(async (tx) => {
      await tx.query('update documents set folder_id = (select folder_id from documents where id = $2) where id = $1', [to.id, from.id]);
      for (const table of ['comments', 'reactions', 'guest_links']) await tx.query(`update ${table} set document_id = $3 where document_id = $1 and view_id = $2`, [from.id, piece.view, to.id]);
    });
  }
  return repoint(ctx, actor, from, plan, new Set(made.map((d) => d.id)));
}

/** Checks a piece against the workspace as it stands now, and indexes what its pages name there: a piece saved before the ones it names had no link to them. */
async function relink(ctx: AppContext, document: DocumentRow): Promise<void> {
  const head = await headVersion(ctx.db, document);
  if (!head) return;
  const checked = await checkDocument(ctx, { orgId: document.org_id, workspaceId: document.workspace_id, attachments: head.attachments, self: document.slug }, { yaml: head.yaml, imports: head.imports, save: true });
  if (checked.errors.length) throw new Error(`${document.slug}: ${checked.errors.map((e) => e.message).join('; ')}`);
  await indexLinks(ctx.db, document.org_id, document.workspace_id, document.id, checked.save!.away);
}

/** Puts the diagram in the folder of that name, made when the workspace has none; its pieces follow it there. */
async function inFolder(ctx: AppContext, actor: Actor, source: { readonly document: DocumentRow; readonly workspace: WorkspaceRow }, name: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const found = await tx.query<{ id: string }>('select id from folders where workspace_id = $1 and lower(name) = lower($2)', [source.workspace.id, name]);
    const id = found[0]?.id ?? randomId();
    if (!found[0]) {
      await tx.query('insert into folders (id, org_id, workspace_id, name) values ($1, $2, $3, $4)', [id, actor.orgId, source.workspace.id, name]);
      await audit(tx, ctx.log, { orgId: actor.orgId, who: actor.who, what: 'folder.create', surface: actor.surface, target: `workspace:${source.workspace.id}`, details: { folderId: id, name } });
    }
    await tx.query('update documents set folder_id = $2 where id = $1', [source.document.id, id]);
  });
}

/** Pages of other documents that named a moved page by `view:diagram>page` name the document that holds it now. */
async function repoint(ctx: AppContext, actor: Actor, from: DocumentRow, plan: FormPlan, mine: ReadonlySet<string>): Promise<string[]> {
  const now = new Map(plan.pieces.map((p) => [p.view, p.slug]));
  const named = new RegExp(`((?:view:|beside:\\s*["']?)\\s*)${escaped(from.slug)}>(${[...now.keys()].map(escaped).join('|')})(?![\\w-])`, 'g');
  const fixed = (s: string): string => s.replace(named, (_all, lead: string, view: string) => `${lead}${now.get(view)}>${view}`);
  const changed: string[] = [];
  for (const id of await linkingDocuments(ctx.db, from.id)) {
    const other = mine.has(id) ? undefined : await documentById(ctx.db, id);
    const head = other ? await headVersion(ctx.db, other) : undefined;
    if (!other || !head) continue;
    const pages = await readAttachments(ctx, actor.orgId, head.attachments.filter(isPage));
    const rewritten = Object.fromEntries(Object.entries(pages).flatMap(([path, bytes]) => (fixed(text(bytes)) === text(bytes) ? [] : [[path, fixed(text(bytes))] as const])));
    const yaml = fixed(head.yaml);
    if (yaml === head.yaml && !Object.keys(rewritten).length) continue;
    try {
      const saved = await saveDocument(ctx, { orgId: actor.orgId, workspaceId: other.workspace_id, documentId: other.id, yaml, attachments: await storeAssets(ctx, actor.orgId, pageFiles(rewritten)), expectedVersionId: head.id, message: `one form: links to ${from.slug} follow its pages`, authorUserId: actor.userId, writer: actor.principal, who: actor.who, surface: actor.surface });
      if (saved.status !== 'conflict') changed.push(other.slug);
    } catch (err) {
      ctx.log.warn('one-form.repoint.failed', { documentId: other.id, slug: other.slug, error: (err as Error).message });
    }
  }
  return changed;
}
