/**
 * The showcases a reader may open (VAN-3143): every done item that holds
 * a page, newest first by the day it was done. It is a list the hub
 * draws from the items, never a folder of copies: the page stays on its
 * item, and an item the reader may not see is never in it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { notFound } from '../http.ts';
import { reachOf } from './access.ts';
import { releaseName } from './commit-target.ts';
import { NEWEST_RELEASE, releaseUnder, SHOWCASE_DUE, showcaseFile, showcaseHref, showcasePath } from './showcase-rules.ts';
import type { Showcase, ShowcaseAsk, ShowcaseBy } from './showcase-shape.ts';
import { itemWhere } from './where.ts';

/** How many showcases one page of the list holds. */
export const SHOWCASES_PAGE = 50;

/** One showcase in the list. */
export interface ShowcaseEntry {
  readonly key: string;
  readonly title: string;
  /** The workspace that keeps the item: its slug and its name. */
  readonly workspace: string;
  readonly space: string;
  /** The day the item was done. */
  readonly done: string;
  /** The newest release that carries its work, as `shop v1.2.0`; none where no release does. */
  readonly release: string | null;
  /** The page's first sentence. */
  readonly sentence: string;
  readonly by: ShowcaseBy;
  readonly edition: number;
  /** A new edition is due: a piece finished or a release landed since this page. */
  readonly due: boolean;
  /** The page as the hub serves it alone, the file it downloads as, where a person reads it in Vantage, and where its item is. */
  readonly page: string;
  readonly file: string;
  readonly view: string;
  readonly item: string;
}

/** A release as a list says it: the repository's own name and the tag. */
export function releaseWords(release: string | null): string | null {
  const r = releaseUnder(release);
  return r ? releaseName(r) : null;
}

/** The showcases the reader may open, in one workspace or in every one, newest done first. */
export async function showcasesOf(ctx: AppContext, p: Principal, opts: { readonly workspace?: string | undefined; readonly key?: string | undefined; readonly offset?: number | undefined; readonly limit?: number | undefined } = {}): Promise<{ rows: ShowcaseEntry[]; total: number }> {
  let workspaces: string[] | undefined;
  if (opts.workspace) {
    const ws = (await ctx.dbRead.query<{ id: string }>('select id from workspaces where org_id = $1 and slug = $2', [p.orgId, opts.workspace]))[0];
    if (!ws) throw notFound(`space ${opts.workspace}`);
    workspaces = [ws.id];
  }
  const { where, params } = await itemWhere(ctx, p, { showcase: 'made', ...(workspaces ? { workspaces } : {}) }, await reachOf(ctx, p));
  // A page a person asked for may be made just before its item is done: it opens by its item, and the list takes it once the work is done.
  const keyed = opts.key ? [...where, `i.key = $${params.length + 1}`] : [...where, "i.class = 'done'"];
  if (opts.key) params.push(opts.key);
  const from = `from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where ${keyed.join(' and ')}`;
  const total = Number((await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n ${from}`, params))[0]?.n ?? 0);
  const limit = Math.min(Math.max(1, opts.limit ?? SHOWCASES_PAGE), SHOWCASES_PAGE);
  const rows = await ctx.dbRead.query<{ key: string; title: string; slug: string; space: string; attested: string | null; since: Date; showcase: Showcase; release: string | null; due: boolean }>(
    `select i.key, i.title, w.slug, w.name as space, to_char(i.attested, 'YYYY-MM-DD') as attested, i.state_since as since, i.showcase, ${NEWEST_RELEASE} as release, ${SHOWCASE_DUE} as due
       ${from} order by coalesce(i.attested::timestamptz, i.state_since) desc, i.key limit ${limit} offset ${Math.max(0, opts.offset ?? 0)}`,
    params,
  );
  return {
    total,
    rows: rows.flatMap((r) => {
      const v = r.showcase;
      if (v.verdict !== 'made') return [];
      return [{ key: r.key, title: r.title, workspace: r.slug, space: r.space, done: r.attested ?? dayOf(r.since), release: releaseWords(r.release), sentence: v.sentence, by: v.by, edition: v.edition ?? 1, due: r.due, page: showcaseHref(r.key, v.fileId), file: showcaseFile(r.key, v.fileId), view: showcasePath(r.slug, r.key), item: `/w/${encodeURIComponent(r.slug)}/work/${encodeURIComponent(r.key)}` }];
    }),
  };
}

/** An item a person asked for a showcase of, with no page yet. */
export interface AskedEntry {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly space: string;
  /** Who the page is for, in the words of the person who asked. */
  readonly audience?: string;
  readonly state: string;
  readonly item: string;
}

/** The items marked for a showcase that have no page yet, the newest asked first, at most one page of them. */
export async function askedOf(ctx: AppContext, p: Principal, workspace?: string): Promise<AskedEntry[]> {
  const { where, params } = await itemWhere(ctx, p, { showcase: 'asked' }, await reachOf(ctx, p));
  const at = workspace ? [...where, `w.slug = $${params.push(workspace)}`] : where;
  const rows = await ctx.dbRead.query<{ key: string; title: string; slug: string; space: string; state: string; ask: ShowcaseAsk }>(
    `select i.key, i.title, w.slug, w.name as space, coalesce((select st ->> 'text' from jsonb_array_elements(k.definition -> 'states') st where st ->> 'id' = i.state), i.state) as state, i.showcase -> 'ask' as ask
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where ${at.join(' and ')} and i.showcase ->> 'verdict' = 'asked' and i.class <> 'parked' order by i.showcase -> 'ask' ->> 'at' desc, i.key limit ${SHOWCASES_PAGE}`,
    params,
  );
  return rows.map((r) => ({ key: r.key, title: r.title, workspace: r.slug, space: r.space, ...(r.ask.audience ? { audience: r.ask.audience } : {}), state: r.state, item: `/w/${encodeURIComponent(r.slug)}/work/${encodeURIComponent(r.key)}` }));
}

/** The list as an agent reads it: one line a showcase, newest first, each with its day, key, title, release, first sentence, and the page's link. */
export async function showcasesText(ctx: AppContext, p: Principal, workspace?: string): Promise<string> {
  const [{ rows, total }, marked] = await Promise.all([showcasesOf(ctx, p, { workspace }), askedOf(ctx, p, workspace)]);
  const where = workspace ? ` in ${workspace}` : '';
  const asked = marked.length ? [`asked for, with no page yet: ${marked.length}`, ...marked.map((r) => `${r.key}  ${r.title}  ${r.state}${r.audience ? `  for ${r.audience}` : ''}`)] : [];
  if (!total) return [`showcases${where}: 0. A done item with pieces gets one where the showcase job is installed (guide#showcases); ?showcase: due lists what is owed.`, ...asked].join('\n');
  const lines = rows.map((r) => `${r.done}  ${r.key}  ${r.title}  ${workspace ? '' : `${r.workspace}  `}${r.release ? `${r.release}  ` : ''}${r.sentence}${r.due ? ' (a new edition is due)' : ''}  ${ctx.config.PUBLIC_URL}${r.page}`);
  return [`showcases${where}: ${total}, newest first${total > rows.length ? `; the newest ${rows.length} are here, and ?showcase: made${workspace ? ` workspace: ${workspace}` : ''} lists every one` : ''}`, ...lines, ...asked].join('\n');
}
