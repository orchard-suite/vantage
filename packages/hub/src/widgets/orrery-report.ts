/**
 * An Orrery report on a dashboard (VAN-5064 point 3): its editions as the
 * person may read them, read for them through the catalog's `for=`, never
 * with the hub's own reach. Each edition opens in Orrery, the report's home
 * (VAN-5064 point 5); the widget draws only the headline numbers each
 * edition kept.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { catalogAsk, type CatalogAsk } from '../catalog/setting.ts';
import { catalogCall } from '../catalog/ask.ts';
import { personOf } from '../standards/steward.ts';
import { numberText, type Money, type PanelStat } from './panel/frame.ts';
import type { OrreryReport, ReportEdition, Unread } from '../web/today-model.ts';
import type { WidgetSize } from './kinds.ts';

/** How many editions each size shows: the newest alone, a list, or two side by side. */
const EDITIONS: Readonly<Record<WidgetSize, number>> = { s: 1, m: 5, l: 2 };

const MoneySchema = z.object({ kind: z.literal('currency'), currency: z.string(), minor: z.boolean().optional() });
const StatSchema = z.object({ name: z.string(), title: z.string(), unit: z.string().optional(), decimals: z.number().optional(), format: MoneySchema.optional().catch(undefined) }).loose();
const PageSchema = z
  .object({
    report: z.object({ key: z.string(), title: z.string() }).loose(),
    editions: z.array(z.object({ number: z.number(), publishedAt: z.string(), summary: z.string().default(''), headline: z.record(z.string(), z.number().nullable()).default({}), period: z.string().optional(), replaced: z.literal(true).optional() }).loose()),
    stats: z.array(StatSchema).default([]),
  })
  .loose();
const ListSchema = z.object({ reports: z.array(z.object({ key: z.string(), title: z.string(), home: z.object({ title: z.string() }).loose().nullish() }).loose()) }).loose();

type Stat = z.output<typeof StatSchema>;

/** A headline number as the report writes it: money in its currency, else its decimals and unit. */
function statText(s: Stat, n: number | null): string {
  if (n === null) return 'None';
  if (s.format) return numberText(n, s.format as Money, true);
  const text = n.toLocaleString('en-US', { maximumFractionDigits: s.decimals ?? 2, minimumFractionDigits: s.decimals ?? 0 });
  return s.unit ? (s.unit === '%' ? `${text}%` : `${text} ${s.unit}`) : text;
}

const page = (setting: CatalogAsk, path: string): { href: string } | Record<string, never> => (setting.web ? { href: `${setting.web}${path}` } : {});
const failed = (err: unknown): string => ((err as Error).name === 'TimeoutError' ? 'Orrery did not answer in time' : (err as Error).message);

async function asked(ctx: AppContext, p: Principal): Promise<{ readonly setting: CatalogAsk; readonly as: string } | undefined> {
  const setting = catalogAsk(ctx.config);
  return setting ? { setting, as: await personOf(ctx.db, p) } : undefined;
}

/** One pinned report, its newest editions the reader may read, each with its headline numbers. */
export async function pinnedReport(ctx: AppContext, p: Principal, key: string, size: WidgetSize): Promise<OrreryReport | Unread> {
  const a = await asked(ctx, p);
  if (!a) return { missing: 'this hub reads no Orrery catalog' };
  try {
    const got = PageSchema.parse(await catalogCall(ctx, p.orgId, a.setting, 'GET', `/v1/reports/${encodeURIComponent(key)}?for=${encodeURIComponent(a.as)}`));
    const at = `/reports/${encodeURIComponent(got.report.key)}`;
    // A revision a later one replaced is not the period's edition.
    const shown = got.editions.filter((e) => !e.replaced).slice(0, EDITIONS[size]);
    const editions: ReportEdition[] = shown.map((e) => ({
      number: e.number,
      at: e.publishedAt,
      summary: e.summary,
      ...(e.period ? { period: e.period } : {}),
      ...page(a.setting, `${at}?edition=${e.number}`),
      numbers: got.stats.map((s): PanelStat => ({ value: e.headline[s.name] ?? null, text: statText(s, e.headline[s.name] ?? null), caption: s.title })),
    }));
    const [newer, older] = editions;
    return {
      key: got.report.key,
      title: got.report.title,
      ...page(a.setting, at),
      editions,
      ...(size === 'l' && newer && older && a.setting.web ? { compare: `${a.setting.web}${at}?edition=${newer.number}&compare=${older.number}` } : {}),
    };
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) return { missing: err.status === 404 || err.status === 403 ? `${key} is not a report you may read in Orrery` : failed(err) };
    ctx.log.warn('widget.report.failed', { report: key, error: failed(err) });
    throw err;
  }
}

/** The reports the reader may read, as Orrery lists them for them, for the gallery to pick one from; none where the hub reads no catalog. */
export async function orreryReports(ctx: AppContext, p: Principal): Promise<{ readonly id: string; readonly title: string }[]> {
  const a = await asked(ctx, p);
  if (!a) return [];
  const got = ListSchema.parse(await catalogCall(ctx, p.orgId, a.setting, 'GET', `/v1/reports?for=${encodeURIComponent(a.as)}`));
  return got.reports.map((r) => ({ id: r.key, title: r.home?.title ? `${r.title} (${r.home.title})` : r.title }));
}
