/**
 * When a page's freshness is worked out again (VAN-3047): at once for the
 * page someone just saved or read whole, and in the run of the detectors
 * for a change anywhere else. A read that fails never fails the save.
 */
import { keepOf, type PageContext } from './kept.ts';
import { refreshCode, refreshReasons } from './fresh.ts';

/** One page's reasons, now. */
export async function refreshPage(ctx: PageContext, orgId: string, documentId: string): Promise<void> {
  const k = await keepOf(ctx.db, documentId);
  if (!k) return;
  if (k.repository) await refreshCode(ctx, orgId, k.repository, [documentId]);
  else if (k.moved.length) await ctx.db.query("update page_keep set moved = '[]' where document_id = $1", [documentId]);
  await refreshReasons(ctx.db, orgId, [documentId]);
}

/** The same, after a save that already landed. */
export async function refreshAfterSave(ctx: PageContext, orgId: string, documentId: string): Promise<void> {
  try {
    await refreshPage(ctx, orgId, documentId);
  } catch (err) {
    ctx.log.warn('pages.refresh.failed', { orgId, documentId, error: (err as Error).message });
  }
}
