/**
 * The Showcases page (VAN-3143): one workspace's showcases, or every
 * workspace's the reader may open, newest first by the day each item was
 * done. Each row opens the page itself.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { calendarDay } from '../day.ts';
import { SHOWCASES_PAGE, showcasesOf } from '../tracking/showcases.ts';

export interface ShowcaseRow {
  readonly key: string;
  readonly title: string;
  /** The day it was done, as a column of dates reads, and as a date. */
  readonly day: string;
  readonly date: string;
  /** The workspace that keeps it; drawn only in the list across workspaces. */
  readonly space?: string;
  readonly release?: string;
  readonly sentence: string;
  readonly due: boolean;
  /** The page, and the item it is on. */
  readonly href: string;
  readonly item: string;
}

export interface ShowcasesPage {
  /** The workspace the list is for; absent for every workspace. */
  readonly space?: { readonly slug: string; readonly name: string };
  readonly total: number;
  readonly rows: readonly ShowcaseRow[];
  /** The next older page of the list, when there is one, and the newer one. */
  readonly older?: string;
  readonly newer?: string;
}

/** The page's model: the list from `from` on, and the links to the pages around it. */
export async function showcasesPage(ctx: AppContext, p: Principal, opts: { readonly space?: { readonly slug: string; readonly name: string }; readonly from?: number }): Promise<ShowcasesPage> {
  const from = opts.from !== undefined && Number.isInteger(opts.from) && opts.from > 0 ? opts.from : 0;
  const { rows, total } = await showcasesOf(ctx, p, { workspace: opts.space?.slug, offset: from });
  const base = opts.space ? `/w/${encodeURIComponent(opts.space.slug)}/showcases` : '/showcases';
  const at = (n: number): string => (n > 0 ? `${base}?from=${n}` : base);
  return {
    ...(opts.space ? { space: opts.space } : {}),
    total,
    rows: rows.map((r) => ({ key: r.key, title: r.title, day: calendarDay(r.done), date: r.done, ...(opts.space ? {} : { space: r.space }), ...(r.release ? { release: r.release } : {}), sentence: r.sentence, due: r.due, href: r.page, item: r.item })),
    ...(from + rows.length < total ? { older: at(from + SHOWCASES_PAGE) } : {}),
    ...(from > 0 ? { newer: at(Math.max(0, from - SHOWCASES_PAGE)) } : {}),
  };
}
