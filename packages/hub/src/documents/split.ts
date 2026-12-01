/**
 * Splitting a document: some of its views now live in another document.
 * What a view needs there (its boxes, its relations, its page) is the
 * author's to write, so the other document must already hold each view.
 * The split takes the views out of this one in one version and remembers
 * where each went (view_aliases), so an old link that names a view by
 * `?view=` opens the document that holds it now (viewMovedTo). A view the
 * document no longer holds is only remembered: that is how a split made
 * by hand is recorded after the fact.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace, type WorkspaceRow } from '../authz.ts';
import { audit } from '../audit.ts';
import { HttpError, badRequest, conflict } from '../http.ts';
import { editDocument } from './edit.ts';
import { documentsOf } from './model.ts';
import { documentBySlug, headVersion, type DocumentRow } from './repo.ts';
import type { MoveActor } from './move.ts';

export interface SplitResult {
  /** The views this split took out of the document; the rest it had already lost. */
  readonly taken: readonly string[];
  /** Every view it now sends to the other document. */
  readonly views: readonly string[];
}

/** The document a split sends views to, as workspace/document; the caller authors there, since the views were written there. */
export async function intoDocument(ctx: AppContext, p: Principal, address: string): Promise<{ readonly document: DocumentRow; readonly workspace: WorkspaceRow }> {
  const [ws, slug, ...rest] = address.split('/');
  if (!ws || !slug || rest.length) throw badRequest(`into is workspace/document, not ${address}`);
  const workspace = await requireWorkspace(ctx.db, p, ws, 'author');
  const document = await documentBySlug(ctx.db, workspace.id, slug);
  if (!document) throw new HttpError(404, `document ${address} not found`);
  return { document, workspace };
}

/** Every view id a version holds, its imports' included. */
export function viewIdsOf(version: { readonly yaml: string; readonly imports: Readonly<Record<string, string>> }): Set<string> {
  return new Set(documentsOf(version.yaml, version.imports).flatMap((d) => (d.views ?? []).map((v) => v.id)));
}

export async function splitViews(
  ctx: AppContext,
  actor: MoveActor & { readonly principal: Principal },
  source: { readonly document: DocumentRow; readonly workspace: WorkspaceRow },
  views: readonly string[],
  into: { readonly document: DocumentRow; readonly workspace: WorkspaceRow },
): Promise<SplitResult> {
  const from = source.document;
  const to = into.document;
  const ids = [...new Set(views)];
  if (!ids.length) throw badRequest('name the views that move (views)');
  if (from.id === to.id) throw badRequest('a split moves views into another document; into names this one');
  const theirs = await headVersion(ctx.db, to);
  const held = theirs ? viewIdsOf(theirs) : new Set<string>();
  const missing = ids.filter((v) => !held.has(v));
  if (missing.length) throw badRequest(`${into.workspace.slug}/${to.slug} does not hold ${missing.join(', ')}; write each view there first, with what it draws, then split`, { missing });
  const head = await headVersion(ctx.db, from);
  const ours = head ? viewIdsOf(head) : new Set<string>();
  const taken = ids.filter((v) => ours.has(v));
  if (taken.length) {
    const r = await editDocument(ctx, {
      orgId: actor.orgId,
      workspaceId: source.workspace.id,
      document: from,
      operations: taken.map((v) => ({ op: 'remove' as const, path: ['views', v] })),
      message: `split: ${taken.join(', ')} moved to ${into.workspace.slug}/${to.slug}`,
      authorUserId: actor.userId,
      writer: actor.principal,
      who: actor.who,
      surface: actor.surface,
    });
    if (r.status === 'conflict') throw conflict(`${source.workspace.slug}/${from.slug} changed while it was split; nothing moved, split again`);
  }
  await ctx.db.transaction(async (tx) => {
    for (const v of ids) {
      await tx.query(
        `insert into view_aliases (document_id, view_id, to_document_id) values ($1, $2, $3)
         on conflict (document_id, view_id) do update set to_document_id = excluded.to_document_id, created_at = now()`,
        [from.id, v, to.id],
      );
    }
    const details = { documentId: from.id, slug: from.slug, into: to.id, intoSlug: to.slug, views: ids, taken };
    await audit(tx, ctx.log, { orgId: actor.orgId, who: actor.who, what: 'document.split', surface: actor.surface, target: `workspace:${from.workspace_id}`, details });
  });
  ctx.log.info('document.split', { documentId: from.id, into: to.id, views: ids, taken, by: actor.userId });
  return { taken, views: ids };
}

/** Where a view that left this document by a split went, as workspace/document; undefined when none did, or the document holds it again. */
export async function viewMovedTo(db: Db, document: DocumentRow, viewId: string): Promise<string | undefined> {
  const rows = await db.query<{ ws: string; slug: string }>(
    `select w.slug as ws, d.slug from view_aliases a join documents d on d.id = a.to_document_id join workspaces w on w.id = d.workspace_id
      where a.document_id = $1 and a.view_id = $2`,
    [document.id, viewId],
  );
  const r = rows[0];
  if (!r) return undefined;
  const head = await headVersion(db, document);
  return head && viewIdsOf(head).has(viewId) ? undefined : `${r.ws}/${r.slug}`;
}
