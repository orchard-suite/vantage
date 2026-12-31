/**
 * What the graph looks at again by itself (VAN-3221), once a day and soon
 * after a write that named a source the hub did not have yet: an import
 * brings a page before the page it rests on, and the line finds its source
 * once both are here. Then the web pages that lines quote.
 */
import type { AppContext } from '../context.ts';
import { LINE, type Line } from './lines.ts';
import { sourceOf, versionsNow } from './source.ts';
import { readWebAgain } from './web.ts';

/** The most lines one pass looks for a source for. */
const A_PASS = 2000;

/** Finds the source of each line that named one the hub did not have when it was written. */
async function findLate(ctx: AppContext, orgId: string): Promise<number> {
  const late = await ctx.db.query<Line & { workspace_id: string | null; registry: string | null; self: string | null }>(
    `select ${LINE}, h.workspace_id, r.prefix as registry, case when s.holder_kind = 'document' then w.slug || '/' || d.slug end as self
       from supports s join things h on h.id = s.holder_id left join workspaces w on w.id = h.workspace_id left join documents d on d.id = s.holder_id
            left join decisions c on c.id = s.holder_id left join decision_registries r on r.id = c.registry_id
      where s.org_id = $1 and s.source is null and s.written_as is not null limit ${A_PASS}`,
    [orgId],
  );
  let found = 0;
  for (const l of late) {
    const source = await sourceOf(ctx.db, orgId, l.written_as!.startsWith('#') && l.self ? `${l.self}${l.written_as}` : l.written_as!, { workspaceId: l.workspace_id, registry: l.registry ?? undefined });
    if (!source?.source) continue;
    const [v] = await versionsNow(ctx, ctx.db, orgId, [{ ...l, ...source }]);
    // Only the row as it was read: a write since then judged its lines itself.
    await ctx.db.query('update supports set source_kind = $5, source = $6, part = $7, v = $8 where holder_id = $1 and slot = $2 and place = $3 and n = $4 and source is null and written_as = $9', [l.holder_id, l.slot, l.place, l.n, source.source_kind, source.source, source.part, v ?? null, l.written_as]);
    found++;
  }
  return found;
}

export async function lookAgain(ctx: AppContext, orgId: string): Promise<void> {
  const found = await findLate(ctx, orgId);
  const web = await readWebAgain(ctx, orgId);
  ctx.log.info('graph.again', { orgId, found, ...web });
}

/** The organizations with a line that rests on the web, or on what the hub does not have. */
export const orgsToLook = async (ctx: AppContext): Promise<string[]> => (await ctx.db.query<{ org_id: string }>("select distinct org_id from supports where source_kind = 'web' or (source is null and written_as is not null)")).map((r) => r.org_id);
