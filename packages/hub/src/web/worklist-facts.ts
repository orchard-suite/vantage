/**
 * What the work list says of a row beyond the item itself (VAN-3211): the
 * feature or the domain it names, as the catalog calls it, and the columns
 * read apart, for the rows drawn, while one is shown.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { FEATURE_STATUS_WORDS, factsOf, keysOf, lastPart, type FeatureStatus } from '../catalog/features.ts';
import { columnsFor, forecastsFor } from '../tracking/query-read.ts';
import { dayOf, calendarDay } from '../day.ts';
import type { WorkSite } from './orchestrate-work-model.ts';
import type { Wide } from './worklist-model.ts';

type Labels = Readonly<Record<string, unknown>>;
const DOMAIN = 'domain:';
const TONE: Readonly<Record<FeatureStatus, NonNullable<WorkSite['tone']>>> = { planned: '', preview: 'info', released: 'ok', retiring: 'warn' };
const domainIn = (l: Labels): string | undefined => (typeof l['domain'] === 'string' && l['domain'].trim() ? l['domain'].trim() : undefined);

/** The place in the product an item sits in: the first feature it names, else its domain alone. */
export const siteOf = (l: Labels): string | undefined => keysOf(l['feature'])[0] ?? (domainIn(l) ? `${DOMAIN}${domainIn(l)}` : undefined);

/** What each of those places is called, read live from the catalog. */
export async function sitesOf(ctx: AppContext, p: Principal, labels: readonly Labels[]): Promise<Readonly<Record<string, WorkSite>>> {
  const ids = [...new Set(labels.flatMap((l) => siteOf(l) ?? []))];
  if (!ids.length) return {};
  const facts = await factsOf(ctx, p, ids.filter((id) => !id.startsWith(DOMAIN)), ids.flatMap((id) => (id.startsWith(DOMAIN) ? [id.slice(DOMAIN.length)] : [])));
  return Object.fromEntries(
    ids.map((id): [string, WorkSite] => {
      if (id.startsWith(DOMAIN)) {
        const d = facts.domains.get(id.slice(DOMAIN.length));
        return [id, { name: `${d?.title ?? lastPart(id.slice(DOMAIN.length))} › no feature yet`, ...(d?.href ? { href: d.href } : {}) }];
      }
      const f = facts.features.get(id);
      return [id, { name: `${f?.domain ? `${f.domain.title} › ` : ''}${f?.title ?? lastPart(id)}`, ...(f?.href ? { href: f.href } : {}), ...(f?.status ? { status: FEATURE_STATUS_WORDS[f.status], tone: TONE[f.status] } : {}) }];
    }),
  );
}

/** The columns read apart, by item key: when each is likely done, how many of its parts are, and what failed on it. */
export async function wideOf(ctx: AppContext, p: Principal, keys: readonly string[], cols: readonly Wide[]): Promise<Readonly<Record<string, Readonly<Partial<Record<Wide, string>>>>>> {
  const ids = [...keys];
  const [forecasts, parts, failed] = await Promise.all([
    cols.includes('forecast') ? forecastsFor(ctx, p, ids) : undefined,
    cols.includes('parts') ? columnsFor(ctx, p, ids, ['parts']) : undefined,
    cols.includes('failed') ? ctx.dbRead.query<{ key: string; what: string | null }>(`select i.key, i.failed ->> 'what' as what from items i where i.org_id = $1 and i.key = any($2::text[]) and i.failed is not null`, [p.orgId, ids]) : undefined,
  ]);
  const by = new Map(failed?.map((f) => [f.key, f.what ?? 'Failed']));
  const today = dayOf();
  return Object.fromEntries(
    ids.flatMap((key) => {
      const f = forecasts?.get(key);
      const says = { ...(f ? { forecast: calendarDay(f.p50, today) } : {}), ...(parts?.get(key)?.['parts'] ? { parts: parts.get(key)!['parts']! } : {}), ...(by.has(key) ? { failed: by.get(key)! } : {}) };
      return Object.keys(says).length ? [[key, says] as const] : [];
    }),
  );
}
