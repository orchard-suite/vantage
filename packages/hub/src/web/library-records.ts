/**
 * The records the Library lists as decided lately (VAN-5044): accepted
 * records in every registry the reader may open, newest decision first.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reach, recordUrl } from '../decisions/read.ts';
import { refOf } from '../decisions/repo.ts';
import type { LibraryRecord } from './library-model.ts';

/** The most records the Library lists. */
export const RECORDS_SHOWN = 12;

export async function decidedLately(ctx: AppContext, p: Principal, limit = RECORDS_SHOWN): Promise<LibraryRecord[]> {
  const r = await reach(ctx, p);
  if (!r.registries.length) return [];
  const rows = await ctx.dbRead.query<{ prefix: string; number: number; title: string; name: string; workspace_id: string; on: string }>(
    `select r.prefix, d.number, d.title, r.name, r.workspace_id, coalesce(d.decided_on, d.updated_on)::text as on
       from decisions d join decision_registries r on r.id = d.registry_id
      where d.registry_id = any($1::text[]) and d.status = 'accepted'
      order by coalesce(d.decided_on, d.updated_on) desc, d.number desc limit $2`,
    [r.registries.map((g) => g.id), limit],
  );
  return rows.flatMap((x) => {
    const space = r.slugs.get(x.workspace_id);
    const ref = refOf(x);
    return space ? [{ ref, title: x.title, space, registry: x.name, on: x.on.slice(0, 10), href: recordUrl(space, ref) }] : [];
  });
}
