/**
 * Documents a space publishes for others to use, in numbered editions: a
 * style decks draw in (VAN-3034) and a page template pages are made from
 * (VAN-3046). The authors of the document's workspace are its stewards.
 * They draft it as any document is drafted and publish its head; an
 * edition names the version it was published from and never changes. A
 * user names it by its address, `workspace/document`, and takes its newest
 * edition, or the one it pins with `@N`.
 */
import type { Model } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { requireWorkspace, workspaceBySlug } from '../authz.ts';
import { badRequest, notFound } from '../http.ts';
import { documentBySlug, headVersion, versionById, type VersionRow } from './repo.ts';
import { loadStored } from './model.ts';
import { checkDocument } from './check.ts';

export interface Edition {
  readonly edition: number;
  readonly versionId: string;
  readonly note: string;
  readonly publishedBy: string | null;
  readonly publishedAt: string;
}

interface EditionRow {
  readonly edition: number;
  readonly version_id: string;
  readonly note: string;
  readonly published_by: string | null;
  readonly published_at: Date;
}

const toEdition = (r: EditionRow): Edition => ({ edition: r.edition, versionId: r.version_id, note: r.note, publishedBy: r.published_by, publishedAt: new Date(r.published_at).toISOString() });

/** What is published this way: the word for it, the block that makes a document one, and where the guide explains it. */
export const PUBLISHED = {
  style: { word: 'style', is: (m: Model) => m.style !== undefined, topic: 'guide#styles' },
  template: { word: 'page template', is: (m: Model) => m.template !== undefined, topic: 'guide#page-templates' },
} as const;
export type Published = keyof typeof PUBLISHED;

const ADDRESS = /^([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)(?:@(\d+))?$/;

/** An address as its user writes it: the document, and the edition it pins. */
export function editionAddress(ref: string): { workspace: string; document: string; edition?: number } | undefined {
  const m = ADDRESS.exec(ref.trim());
  return m ? { workspace: m[1]!, document: m[2]!, ...(m[3] !== undefined ? { edition: Number(m[3]) } : {}) } : undefined;
}

export async function editionsOf(db: Db, documentId: string): Promise<Edition[]> {
  return (await db.query<EditionRow>('select edition, version_id, note, published_by, published_at from document_editions where document_id = $1 order by edition desc', [documentId])).map(toEdition);
}

/** What the document at an address is published as, from its head: a style, a page template, or nothing. */
export async function publishedAs(ctx: AppContext, p: Principal, ref: string): Promise<Published | undefined> {
  const at = editionAddress(ref);
  if (!at) return undefined;
  const ws = await requireWorkspace(ctx.db, p, at.workspace, 'viewer');
  const doc = await documentBySlug(ctx.db, ws.id, at.document);
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  const model = head ? loadStored(head.yaml, head.imports).model : undefined;
  return model ? (Object.keys(PUBLISHED) as Published[]).find((k) => PUBLISHED[k].is(model)) : undefined;
}

/** Publishes a document's head as its next edition. Only its stewards, the authors of its workspace, may; the head must be what is published and have no error. */
export async function publishEdition(ctx: AppContext, p: Principal, as: Published, ref: string, note: string): Promise<Edition> {
  const { word, is, topic } = PUBLISHED[as];
  const at = editionAddress(ref);
  if (!at || at.edition !== undefined) throw badRequest(`a ${word} is published by its document's address, workspace/document; ${ref} is not one`);
  const ws = await requireWorkspace(ctx.db, p, at.workspace, 'author');
  const doc = await documentBySlug(ctx.db, ws.id, at.document);
  if (!doc) throw notFound('document');
  const head = await headVersion(ctx.db, doc);
  if (!head) throw notFound('version');
  const model = loadStored(head.yaml, head.imports).model;
  if (!model || !is(model)) throw badRequest(`${ref} has no ${as} block; a ${word} is a document with ${as}: (${topic})`);
  const { errors } = await checkDocument(ctx, { orgId: p.orgId, workspaceId: ws.id, attachments: head.attachments, self: doc.slug }, { yaml: head.yaml, imports: head.imports });
  if (errors.length) throw badRequest(`${ref} has errors and cannot be published: ${errors.map((e) => e.message).join('; ')}`);
  const rows = await ctx.db.query<EditionRow>(
    `insert into document_editions (org_id, document_id, edition, version_id, note, published_by)
     values ($1, $2, coalesce((select max(edition) from document_editions where document_id = $2), 0) + 1, $3, $4, $5)
     returning edition, version_id, note, published_by, published_at`,
    [p.orgId, doc.id, head.id, note, p.userId],
  );
  return toEdition(rows[0]!);
}

/** Which edition an address means now, and the version it is; none for one never published. */
export async function editionAt(ctx: AppContext, orgId: string, ref: string): Promise<{ readonly edition: number; readonly version_id: string } | undefined> {
  const at = editionAddress(ref);
  if (!at) return undefined;
  const ws = await workspaceBySlug(ctx.db, orgId, at.workspace);
  const doc = ws ? await documentBySlug(ctx.db, ws.id, at.document) : undefined;
  if (!doc) return undefined;
  const rows = await ctx.db.query<{ edition: number; version_id: string }>(
    at.edition !== undefined ? 'select edition, version_id from document_editions where document_id = $1 and edition = $2' : 'select edition, version_id from document_editions where document_id = $1 order by edition desc limit 1',
    at.edition !== undefined ? [doc.id, at.edition] : [doc.id],
  );
  return rows[0];
}

/** The version an address means now, with its edition. */
export async function editionVersion(ctx: AppContext, orgId: string, ref: string): Promise<{ readonly edition: number; readonly version: VersionRow } | undefined> {
  const row = await editionAt(ctx, orgId, ref);
  const version = row ? await versionById(ctx.db, row.version_id) : undefined;
  return row && version ? { edition: row.edition, version } : undefined;
}
