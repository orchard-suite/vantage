/**
 * One page of a document as a person edits it in the browser (VAN-3046):
 * its Markdown with the version it was read from, and a save that names
 * that version. The Markdown is the page's own text, whether the document
 * keeps it in a file or in its YAML, so what an agent patches and what a
 * person types are one text. A page that moved since is merged line by
 * line, and where both sides changed the same lines the answer hands back
 * each side, for the person to pick from.
 */
import { SHIPPED_TEMPLATES } from '@vantage/model';
import { templateSections } from '@vantage/render';
import { diff3Merge } from 'node-diff3';
import { parse } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { readerNarrowing } from '../access/narrowing.ts';
import { badRequest, forbidden, HttpError, notFound } from '../http.ts';
import { whoOf } from '../decisions/write.ts';
import { applyEdits } from './edit.ts';
import { incomingFiles, pageFiles, readPage } from './pages.ts';
import { headVersion, versionById, type DocumentRow, type VersionRow } from './repo.ts';
import { templatesFor } from './page-templates.ts';
import { saveDocument } from './save.ts';

export interface PageText {
  /** The version of the document the Markdown was read from. */
  readonly version: string;
  readonly markdown: string;
}

/** A run of lines both sides agree on, or one place both changed. */
export type MergePart = { readonly text: string } | { readonly mine: string; readonly theirs: string };

export type PageSave =
  | { readonly status: 'saved' | 'unchanged'; readonly version: string; /** The sections the page's template requires and it has not. */ readonly owed: readonly string[] }
  /** Both sides changed the same lines: the page in parts, and the version the picked text is saved over. */
  | { readonly status: 'conflict'; readonly version: string; readonly parts: readonly MergePart[] };

interface Held {
  /** The page's file, or none when the document keeps the words in its YAML. */
  readonly file: string | undefined;
  readonly text: string;
}

/** Where a version keeps a page's words. */
async function held(ctx: AppContext, v: VersionRow, view: string): Promise<Held | undefined> {
  const views = (parse(v.yaml) as { views?: unknown } | null)?.views;
  const at = Array.isArray(views) ? (views as Record<string, unknown>[]).find((x) => x?.['id'] === view && x['kind'] === 'doc') : undefined;
  if (!at) return undefined;
  if (typeof at['file'] !== 'string') return { file: undefined, text: typeof at['text'] === 'string' ? at['text'] : '' };
  const text = await readPage(ctx, v, at['file']);
  return text === undefined ? undefined : { file: at['file'], text };
}

/** The page as it stands. A page with a part kept from this person is not theirs to edit whole (VAN-2012), and one kept from them is not there. */
async function standing(ctx: AppContext, p: Principal, doc: DocumentRow, view: string): Promise<{ readonly head: VersionRow; readonly now: Held }> {
  const head = await headVersion(ctx.db, doc);
  const now = head ? await held(ctx, head, view) : undefined;
  const n = await readerNarrowing(ctx.db, p, doc);
  if (!head || !now || (now.file !== undefined && n?.pages.has(now.file))) throw notFound(`page ${view}`);
  if (now.file === undefined ? n?.pages.size : n?.sections.has(now.file) || n?.withheld.has(now.file)) throw forbidden('Part of this document is restricted to others, so only the people it names edit this page here (VAN-2012).');
  return { head, now };
}

/** A page's Markdown, with the version to save it over. */
export async function readPageText(ctx: AppContext, p: Principal, doc: DocumentRow, view: string): Promise<PageText> {
  const { head, now } = await standing(ctx, p, doc, view);
  return { version: head.id, markdown: now.text };
}

const linesOf = (text: string): string[] => text.replace(/\n$/, '').split('\n');

/** Saves a page's whole Markdown over the version it was read from. */
export async function savePageText(ctx: AppContext, p: Principal, doc: DocumentRow, view: string, input: { readonly markdown: string; readonly base: string; readonly message?: string | undefined }): Promise<PageSave> {
  const { head, now } = await standing(ctx, p, doc, view);
  const from = input.base === head.id ? head : await versionById(ctx.db, input.base);
  const was = from?.document_id === doc.id ? await held(ctx, from, view) : undefined;
  if (!was) throw badRequest('base is no version of this document that holds the page; read the page again');
  const regions = diff3Merge(linesOf(input.markdown), linesOf(was.text), linesOf(now.text), { excludeFalseConflicts: true, stringSeparator: '\n' });
  if (regions.some((r) => r.conflict)) return { status: 'conflict', version: head.id, parts: regions.map((r) => (r.conflict ? { mine: r.conflict.a.join('\n'), theirs: r.conflict.b.join('\n') } : { text: (r.ok ?? []).join('\n') })) };
  const text = `${regions.flatMap((r) => r.ok ?? []).join('\n').replace(/\n+$/, '')}\n`;
  if (text === now.text) return { status: 'unchanged', version: head.id, owed: [] };
  const r = await saveDocument(ctx, {
    orgId: p.orgId,
    workspaceId: doc.workspace_id,
    documentId: doc.id,
    yaml: now.file === undefined ? applyEdits(head.yaml, [{ op: 'set', path: ['views', view, 'text'], value: text }]) : head.yaml,
    files: incomingFiles(ctx, p.orgId, now.file === undefined ? {} : pageFiles({ [now.file]: text })),
    message: input.message,
    expectedVersionId: head.id,
    authorUserId: p.userId,
    writer: p,
    who: whoOf(p),
    surface: p.surface,
  });
  if (r.status === 'conflict') throw new HttpError(409, 'The page was saved by someone else a moment ago. Press Save again.');
  const missing = r.status === 'saved' ? (r.owed ?? []).flatMap((o) => (o.code === 'template-section-missing' ? (o.targets ?? []) : [])) : [];
  return { status: r.status === 'unchanged' ? 'unchanged' : 'saved', version: r.version.id, owed: missing.length ? await headingsOf(ctx, doc, r.version.yaml, missing) : [] };
}

/** The headings a template gives the sections with these anchors, in the template's order. */
async function headingsOf(ctx: AppContext, doc: DocumentRow, yaml: string, anchors: readonly string[]): Promise<string[]> {
  const own = await templatesFor(ctx, { orgId: doc.org_id, workspaceId: doc.workspace_id }, yaml);
  const views = (parse(yaml) as { views?: readonly { template?: string }[] }).views ?? [];
  const templates = views.flatMap(({ template: ref }) => (ref ? [own[ref] ?? SHIPPED_TEMPLATES[ref]].filter((t) => t !== undefined) : []));
  return [...new Set(templates.flatMap((t) => templateSections(t)).filter((s) => anchors.includes(s.id)).map((s) => s.heading))];
}
