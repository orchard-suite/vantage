/**
 * Kinds saved while a kind on a base could still draw its whole lifecycle,
 * written again as what each changes from its base (VAN-3179 point 3). The
 * worker runs it as it starts. Each file is saved by the hub as a new
 * version, with the credit of the one it builds on, and only when its
 * steps read the same after as before. A file the hub cannot write again
 * stays as it is and is logged.
 */
import { parseDocumentText } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { saveDocument } from '../documents/save.ts';
import { withProofAct } from '../flow/write.ts';
import { baseOf } from '../setup/kind-diff.ts';
import { lifecycleKey } from './kind-changes.ts';
import { asChanges } from './kind-whole.ts';
import { kindOf, type KindDef } from './kinds.ts';

type Row = { readonly address: string; readonly org_id: string; readonly workspace_id: string; readonly document_id: string; readonly version_id: string; readonly yaml: string; readonly definition: KindDef };

/** Writes each kind that draws a whole lifecycle over its base as its changes. Answers how many it wrote. */
export async function convertWhole(ctx: AppContext): Promise<number> {
  const rows = await ctx.db.query<Row>(
    `select k.address, k.org_id, k.workspace_id, k.document_id, v.id as version_id, v.yaml, k.definition
       from item_kinds k join documents d on d.id = k.document_id join versions v on v.id = d.head_version_id
      where k.definition ->> 'base' is not null and k.definition -> 'drawnIn' ->> 'shipped' is null and k.definition -> 'drawnIn' ->> 'kind' is null
      order by k.org_id, k.address`,
  );
  let wrote = 0;
  for (const r of rows) {
    try {
      const base = await baseOf(ctx.db, r.definition);
      const changes = base ? asChanges(r.yaml, base) : undefined;
      if (!base || changes === undefined) continue;
      const laid = (text: string): KindDef => kindOf(parseDocumentText(text, 'kind.vantage.yaml').document!, base)!;
      // Steps drawn whole said what proof does by drawing its moves; a difference may leave that unsaid, so it is written (VAN-3170).
      const was = laid(r.yaml).proof;
      const yaml = laid(changes).proof === was ? changes : withProofAct(changes, was ?? 'moves');
      if (lifecycleKey(laid(yaml)) !== lifecycleKey(laid(r.yaml))) throw new Error('its changes would not lay back as the steps it has');
      const saved = await saveDocument(ctx, {
        orgId: r.org_id,
        workspaceId: r.workspace_id,
        documentId: r.document_id,
        yaml,
        expectedVersionId: r.version_id,
        message: `names only what its steps change from ${r.definition.base}, so a fix to that base reaches it; its steps are the same`,
        authorUserId: null,
        credit: 'carry',
        who: 'Vantage',
        surface: 'system',
      });
      if (saved.status !== 'saved') continue;
      wrote++;
      ctx.log.info('kinds.changes-written', { kind: r.address, base: r.definition.base, version: saved.version.id });
    } catch (err) {
      ctx.log.warn('kinds.changes-unwritten', { kind: r.address, error: err as Error });
    }
  }
  return wrote;
}
