/**
 * The Showcases page (VAN-3143): one workspace's showcases, or every
 * workspace's the reader may open, newest first by the day each item was
 * done. Each row opens its page inside Vantage, where it downloads too.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { calendarDay } from '../day.ts';
import { askedOf, SHOWCASES_PAGE, showcasesOf } from '../tracking/showcases.ts';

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
  /** Items a person marked for a showcase that have no page yet; on the list's first page only. */
  readonly asked?: readonly { readonly key: string; readonly title: string; readonly href: string; readonly state: string; readonly audience?: string; readonly space?: string }[];
  /** The next older page of the list, when there is one, and the newer one. */
  readonly older?: string;
  readonly newer?: string;
}

/** One showcase read inside Vantage: the page in a frame, under what it is about, with its file to download or open alone. */
export interface ShowcasePage {
  readonly key: string;
  readonly title: string;
  readonly day: string;
  readonly date: string;
  readonly release?: string;
  readonly sentence: string;
  readonly edition: number;
  /** Who made it: the showcase job, or a person. */
  readonly by: 'job' | 'person';
  readonly due: boolean;
  /** The page as the hub serves it alone, which the frame draws; the file it downloads as; its item; and its space's list. */
  readonly frame: string;
  readonly file: string;
  readonly item: string;
  readonly list: string;
}

/** An item's showcase as a person reads it in Vantage, or nothing when the item holds no page the reader may open. */
export async function showcasePage(ctx: AppContext, p: Principal, space: string, key: string): Promise<ShowcasePage | undefined> {
  const r = (await showcasesOf(ctx, p, { workspace: space, key, limit: 1 })).rows[0];
  if (!r) return undefined;
  return { key: r.key, title: r.title, day: calendarDay(r.done), date: r.done, ...(r.release ? { release: r.release } : {}), sentence: r.sentence, edition: r.edition, by: r.by, due: r.due, frame: r.page, file: r.file, item: r.item, list: `/w/${encodeURIComponent(space)}/showcases` };
}

/** The page's model: the list from `from` on, and the links to the pages around it. */
export async function showcasesPage(ctx: AppContext, p: Principal, opts: { readonly space?: { readonly slug: string; readonly name: string }; readonly from?: number }): Promise<ShowcasesPage> {
  const from = opts.from !== undefined && Number.isInteger(opts.from) && opts.from > 0 ? opts.from : 0;
  const [{ rows, total }, asked] = await Promise.all([showcasesOf(ctx, p, { workspace: opts.space?.slug, offset: from }), from ? [] : askedOf(ctx, p, opts.space?.slug)]);
  const base = opts.space ? `/w/${encodeURIComponent(opts.space.slug)}/showcases` : '/showcases';
  const at = (n: number): string => (n > 0 ? `${base}?from=${n}` : base);
  return {
    ...(opts.space ? { space: opts.space } : {}),
    total,
    rows: rows.map((r) => ({ key: r.key, title: r.title, day: calendarDay(r.done), date: r.done, ...(opts.space ? {} : { space: r.space }), ...(r.release ? { release: r.release } : {}), sentence: r.sentence, due: r.due, href: r.view, item: r.item })),
    ...(asked.length ? { asked: asked.map((r) => ({ key: r.key, title: r.title, href: r.item, state: r.state, ...(r.audience ? { audience: r.audience } : {}), ...(opts.space ? {} : { space: r.space }) })) } : {}),
    ...(from + rows.length < total ? { older: at(from + SHOWCASES_PAGE) } : {}),
    ...(from > 0 ? { newer: at(Math.max(0, from - SHOWCASES_PAGE)) } : {}),
  };
}
