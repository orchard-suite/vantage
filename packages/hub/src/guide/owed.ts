/**
 * What a guide owes, for an agent: its coverage as text at `<guide>/stale`,
 * the chapter a feature with no page would sit nearest, and the pages the
 * draft job is handed. The job is handed a page once for each time it falls
 * behind, so a proposal nobody has read yet is never written twice.
 */
import { bookChapters } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { timeZone } from '../day.ts';
import { personPrincipal } from '../models/desk.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { chapterNumber, type GuideBook, type GuidePage } from './book.ts';
import { coveredFeatures, healthOf, type GuideHealth, type PageHealth } from './coverage.ts';
import { spaceGuide } from './of.ts';
import type { CoveredFeature } from './seen.ts';

/** The most pages one run of the draft job is handed. */
export const OWED_AT_ONCE = 3;

/** The chapter that teaches the most of a feature's domain, where a line on the feature would go; none when no chapter touches it. */
export function nearestChapter(b: Pick<GuideBook, 'guide' | 'pages'>, feature: CoveredFeature, features: readonly CoveredFeature[]): GuidePage | undefined {
  const near = new Set(features.filter((f) => f.domain && f.domain === feature.domain).map((f) => f.id));
  let best: { readonly page: GuidePage; readonly n: number } | undefined;
  for (const id of bookChapters(b.guide)) {
    const page = b.pages.get(id);
    const n = new Set((page?.chapter?.uses ?? []).flatMap((u) => b.pages.get(u)?.features ?? []).filter((f) => near.has(f))).size;
    if (page && n > (best?.n ?? 0)) best = { page, n };
  }
  return best?.page;
}

/** One line on where a feature with no page would go in the book. */
export function placeLine(b: Pick<GuideBook, 'guide' | 'pages'>, feature: CoveredFeature, features: readonly CoveredFeature[]): string | undefined {
  const c = nearestChapter(b, feature, features);
  return c && `Chapter ${chapterNumber(b, c.id)}, ${c.title}, teaches the most of ${feature.domain}: say there what it is for, or say why no chapter needs it.`;
}

/** A guide's coverage as text: each page that may be out of date and why, and each feature with no page. */
export function coverageText(b: GuideBook, h: GuideHealth, features: readonly CoveredFeature[]): string {
  const behind = [...h.chapters.filter((c) => c.state === 'maybe'), ...h.maybe];
  const draft = (x: { readonly draft?: string }): string => (x.draft ? ` ${x.draft} has its draft.` : '');
  const row = (x: PageHealth): string => `- ${b.address}/${x.page}  ${x.chapter ? `${x.chapter}. ` : ''}${x.title}${x.part ? `, under "${x.part}"` : ''}: ${x.says ?? ''}${draft(x)}`;
  return [
    `${b.name}: ${h.right.length} of ${h.features} features have a page that is right, ${behind.length} ${behind.length === 1 ? 'page' : 'pages'} may be out of date, and ${h.none.length} have no page.`,
    ...(behind.length ? ['', '## May be out of date', '', ...behind.map(row)] : []),
    ...(h.none.length ? ['', '## No page yet', '', ...h.none.map(({ feature, draft: d }) => `- feature:${feature.id}  ${feature.title}, in ${feature.domain}. ${placeLine(b, feature, features) ?? ''}${draft(d ? { draft: d } : {})}`.trimEnd())] : []),
    '',
  ].join('\n');
}

/** The coverage of a guide as text, for its reader; none where nothing answered what its features are. */
export async function guideCoverage(ctx: AppContext, p: Principal, ws: AccessibleWorkspace | undefined, b: GuideBook, features: readonly CoveredFeature[] | undefined): Promise<string> {
  if (!features) return `${b.name}: the catalog did not say which features ${ws?.name ?? 'the program'} has, so nothing can be counted.`;
  return coverageText(b, await healthOf(ctx, p, b, features, timeZone()), features);
}

/** A page a guide owes, as a run of the draft job is handed it. */
export interface OwedPage {
  /** A page's id, or `feature:<id>` for a feature with none. */
  readonly page: string;
  readonly title: string;
  readonly says: string;
  /** Names this one time it fell behind. */
  readonly mark: string;
}

/** Every page a guide owes that no item has a draft of, chapters first: more people read those. */
export function owedPages(h: GuideHealth): OwedPage[] {
  const behind = [...h.chapters, ...h.maybe].filter((x) => x.state === 'maybe' && !x.draft);
  return [
    ...behind.map((x) => ({ page: x.page, title: x.title, says: x.says ?? '', mark: `${x.page}@${x.since ?? ''}` })),
    ...h.none.filter((x) => !x.draft).map(({ feature: f }) => ({ page: `feature:${f.id}`, title: f.title, says: `${f.title} has no page.`, mark: `feature:${f.id}` })),
  ];
}

/** What the draft job of a space has to do now: the pages owed that no run of its install was handed, read as the person who turned it on. */
export async function owedTo(ctx: AppContext, i: { readonly id: string; readonly orgId: string; readonly workspaceId: string; readonly onBy: string | null }): Promise<{ readonly read: string; readonly pages: readonly OwedPage[] } | string> {
  const p = i.onBy ? await personPrincipal(ctx.db, i.onBy) : undefined;
  const slug = (await workspaceById(ctx.db, i.workspaceId))?.slug;
  if (!p || !slug) return 'the person who turned it on is gone';
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  const [book, features] = [await spaceGuide(ctx, p, ws), await coveredFeatures(ctx, p, ws)];
  if (!book) return 'its space keeps no guide';
  if (!features) return 'the catalog did not say which features the program has';
  const handed = new Set((await ctx.db.query<{ mark: string }>("select x ->> 'mark' as mark from job_fires f, jsonb_array_elements(coalesce(f.cause -> 'guide' -> 'pages', '[]'::jsonb)) x where f.install_id = $1 and f.held is null", [i.id])).map((r) => r.mark));
  const pages = owedPages(await healthOf(ctx, p, book, features, timeZone())).filter((x) => !handed.has(x.mark));
  return pages.length ? { read: `${book.address}/stale`, pages: pages.slice(0, OWED_AT_ONCE) } : 'no page of its guide is owed';
}
