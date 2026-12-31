/**
 * Gives the parts of every document an id (VAN-3045), each box its hash,
 * each spine its seams (VAN-3111), and the lines its parts rest on (VAN-3221): each document whose head the parts
 * index has not read is read once, after the migrations. A save keeps
 * them from then on.
 */
import { MapAssetSource } from '@vantage/render';
import { pageBytes } from '../decisions/citations.ts';
import type { Attachment } from '../documents/assets.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import { groundsOf, partsOf } from '../render/save-facts.ts';
import { holdDocument } from '../graph/document-lines.ts';
import { holdProposal } from '../graph/item-lines.ts';
import { blockIn } from '../tracking/proposal.ts';
import type { AppContext } from '../context.ts';
import { syncParts } from './things.ts';
import { indexSeams, SPINE } from '../conflicts/seams.ts';

export async function backfillParts(ctx: AppContext): Promise<number> {
  const docs = await ctx.db.query<{ id: string; org_id: string; workspace_id: string; slug: string; version_id: string; yaml: string; imports: ImportMap; attachments: Attachment[] }>(
    'select d.id, d.org_id, d.workspace_id, d.slug, v.id as version_id, v.yaml, v.imports, v.attachments from documents d join versions v on v.id = d.head_version_id where d.parts_version_id is distinct from d.head_version_id order by d.id',
  );
  for (const d of docs) {
    try {
      const { model, document } = loadStored(d.yaml, d.imports);
      const parts = model ? partsOf(model, new MapAssetSource({ ...(await pageBytes(ctx, d.org_id, d.attachments)) })) : [];
      await ctx.db.transaction(async (tx) => {
        await syncParts(tx, d, d.version_id, parts);
        // No one wrote it now, so nothing is refused: a source that is not there shows on its line (VAN-3221).
        await holdDocument(ctx, tx, d, model ? groundsOf(model, document) : [], undefined);
        if (d.slug === SPINE) await indexSeams(ctx, tx, d.org_id, d.workspace_id);
      });
    } catch (err) {
      ctx.log.warn('parts.backfill.failed', { documentId: d.id, error: (err as Error).message });
    }
  }
  ctx.log.info('parts.backfill.end', { documents: docs.length });
  return docs.length;
}

/** Puts the evidence of each open proposal in the index of what claims rest on (VAN-3221), for one written before it was kept there. */
export async function backfillProposals(ctx: AppContext): Promise<number> {
  const rows = await ctx.db.query<{ id: string; org_id: string; workspace_id: string; text: string }>(
    "select i.id, i.org_id, i.workspace_id, b.text from item_rows i join item_bodies b on b.id = i.body_id where i.class not in ('done', 'parked') and position('```proposal' in b.text) > 0 and not exists (select 1 from supports s where s.holder_id = i.id and s.slot = 'proposal')",
  );
  let held = 0;
  for (const r of rows) {
    const evidence = blockIn(r.text)?.evidence ?? [];
    if (!evidence.length) continue;
    await ctx.db.transaction((tx) => holdProposal(ctx, tx, { id: r.id, orgId: r.org_id, workspaceId: r.workspace_id }, evidence, undefined));
    held += 1;
  }
  return held;
}
