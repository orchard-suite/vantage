/**
 * An Analytics tile on a dashboard (VAN-5059 point 10): one of the week's
 * numbers at one zoom, read through the same answer Analytics draws, for
 * the person who opens the dashboard, so it shows what Analytics shows them.
 * Its ref names the number, the zoom, and whether it counts the reader's own.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { analyticsOf, lensOf, zoomOf } from '../analytics/read.ts';
import { tiles } from '../web/analytics-page.ts';
import { tileOfRef } from './tiles.ts';
import type { AnalyticsTile, Unread } from '../web/today-model.ts';

/** One pinned tile, this week, as Analytics shows it to the reader. */
export async function pinnedTile(ctx: AppContext, p: Principal, ref: string): Promise<AnalyticsTile | Unread> {
  const r = tileOfRef(ref);
  if (!r) return { missing: `${ref} is not a number Analytics shows` };
  try {
    const zoom = await zoomOf(ctx, p, r.zoom);
    const a = await analyticsOf(ctx, p, zoom, lensOf(r.mine ? 'mine' : undefined));
    const t = tiles(a).find((x) => x.id === r.tile)!;
    return { ...t, zoom: zoom.name, mine: r.mine, href: `/analytics/${encodeURIComponent(r.zoom)}${r.mine ? '?p=mine' : ''}` };
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) return { missing: err.message };
    throw err;
  }
}
