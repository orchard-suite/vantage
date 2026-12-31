/** Brings what each space's estate lacks up to now (VAN-0004): a run of the detectors calls it before they look, after the pages' freshness. */
import { countAuthors } from '../analytics/commits.ts';
import type { PageContext } from '../pages/kept.ts';
import { readFirst } from './keep.ts';
import { measureEstate } from './measure.ts';

export async function refreshEstate(ctx: PageContext, orgId: string, net = false): Promise<void> {
  const read = await readFirst(ctx, orgId);
  // Each read of a repository counts its authors; the nightly net counts every one again.
  if (net) await countAuthors(ctx.db, orgId);
  await measureEstate(ctx, orgId);
  ctx.log.info('estate.refreshed', { orgId, read });
}
