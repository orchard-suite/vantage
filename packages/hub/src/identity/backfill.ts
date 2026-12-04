/**
 * Gives the parts of every document an id (VAN-3045), each box its hash,
 * and each spine its seams (VAN-3111): each document whose head the parts
 * index has not read is read once, after the migrations. A save keeps
 * them from then on.
 */
import { MapAssetSource } from '@vantage/render';
import type { IndexContext } from '../decisions/citations.ts';
import { pageBytes } from '../decisions/citations.ts';
import type { Attachment } from '../documents/assets.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import { partsOf } from '../render/save-facts.ts';
import { syncParts } from './things.ts';
import { indexSeams, SPINE } from '../conflicts/seams.ts';

export async function backfillParts(ctx: IndexContext): Promise<number> {
  const docs = await ctx.db.query<{ id: string; org_id: string; workspace_id: string; slug: string; version_id: string; yaml: string; imports: ImportMap; attachments: Attachment[] }>(
    'select d.id, d.org_id, d.workspace_id, d.slug, v.id as version_id, v.yaml, v.imports, v.attachments from documents d join versions v on v.id = d.head_version_id where d.parts_version_id is distinct from d.head_version_id order by d.id',
  );
  for (const d of docs) {
    try {
      const model = loadStored(d.yaml, d.imports).model;
      const parts = model ? partsOf(model, new MapAssetSource({ ...(await pageBytes(ctx, d.org_id, d.attachments)) })) : [];
      await ctx.db.transaction(async (tx) => {
        await syncParts(tx, d, d.version_id, parts);
        if (d.slug === SPINE) await indexSeams(ctx, tx, d.org_id, d.workspace_id);
      });
    } catch (err) {
      ctx.log.warn('parts.backfill.failed', { documentId: d.id, error: (err as Error).message });
    }
  }
  ctx.log.info('parts.backfill.end', { documents: docs.length });
  return docs.length;
}
