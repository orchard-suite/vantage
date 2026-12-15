/**
 * The reads of the kinds that point at one thing (VAN-5058 point 5,
 * VAN-5059 point 2): an item, a program, and an Orrery saved query, each
 * read as the person who opens the dashboard, from its home's own rows. A
 * thing the reader may not see, or that is gone, reads as missing and
 * says so; it never fails the page. An Orrery query is read through the
 * catalog's `for=` (VAN-5058 point 8), never with the hub's own reach.
 */
import { HttpError } from '../http.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { catalogCall } from '../catalog/ask.ts';
import { personOf } from '../standards/steward.ts';
import { get } from '../tracking/read.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import type { OrreryRows, PinnedItem, TodayProgram, Unread } from '../web/today-model.ts';
import type { WidgetSize } from './kinds.ts';
import { programRow } from './read.ts';

/** How long a widget waits for a saved query: as long as Orrery's own page would take to read it, not the Desk's quick ask. */
export const QUERY_WAIT_MS = 10_000;

/** How many of a query's rows each size of the Orrery widget shows. */
export const ORRERY_ROWS: Readonly<Partial<Record<WidgetSize, number>>> = { m: 8, l: 25 };

/** A pinned item as the reader sees it now. */
export async function pinnedItem(ctx: AppContext, p: Principal, key: string, size: WidgetSize): Promise<PinnedItem | Unread> {
  const [got] = await get(ctx, p, [key]);
  if (!got || !('card' in got)) return { missing: got && 'error' in got ? `${key} is not one you can open: ${got.error}` : `${key} is not one you can open` };
  const c = got.card;
  const g = c.goal;
  return {
    key: c.key,
    title: c.title,
    href: `/w/${encodeURIComponent(c.kind.split('/')[0]!)}/work/${encodeURIComponent(c.key)}`,
    kindName: c.kindName,
    state: c.stateText,
    cls: c.class,
    ...(c.turn && c.class !== 'done' && c.class !== 'parked' ? { turn: c.turn } : {}),
    ...(g ? { goal: { progress: g.progress ?? 0, ...(g.pace !== undefined ? { pace: g.pace } : {}), behind: g.behind === true } } : {}),
    ...(size === 'm' && c.criteria?.length ? { criteria: c.criteria.map((x) => ({ text: x.text, met: x.tick !== null })) } : {}),
  };
}

/** A pinned program as the reader sees it now: its health and its work. */
export async function pinnedProgram(ctx: AppContext, p: Principal, id: string): Promise<TodayProgram | Unread> {
  const scopes = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
  const s = scopes.find((x) => x.id === id && x.kind === 'program');
  if (!s) return { missing: `program ${id} is not one this hub knows` };
  try {
    const { weight: _w, ...row } = await programRow(ctx, p, { id: s.id, name: s.name });
    return row;
  } catch (err) {
    ctx.log.debug('widget.program.unread', { scope: id, error: err as Error });
    return { missing: `${s.name} is not one you can open` };
  }
}

/** A column Orrery shows as money: its currency, and whether it stores the smallest unit (cents). */
const MoneySchema = z.object({ kind: z.literal('currency'), currency: z.string(), minor: z.boolean().optional() });
type Money = z.output<typeof MoneySchema>;

const AnswerSchema = z
  .object({
    columns: z.array(z.object({ id: z.string(), title: z.string(), kind: z.string().optional(), format: MoneySchema.optional().catch(undefined) }).loose()),
    rows: z.array(z.object({ key: z.string(), values: z.array(z.unknown()) }).loose()),
    kept: z.number(),
    groups: z.array(z.object({ column: z.string(), value: z.unknown(), count: z.number(), totals: z.record(z.string(), z.unknown()).optional() }).loose()).optional(),
  })
  .loose();

const QuerySchema = z.object({ id: z.string(), title: z.string() }).loose();

/** A column as the widget shows it: an instant's column says so, so the page draws each in the reader's zone. */
const columnOf = (c: { id: string; title: string; kind?: string | undefined }) => ({ id: c.id, title: c.title, ...(c.kind === 'datetime' ? { time: true as const } : {}) });

/** A number as Orrery's page shows it: money in its currency, anything else grouped with at most two decimals. */
function numberText(n: number, money: Money | undefined): string {
  if (!money) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const f = new Intl.NumberFormat('en-US', { style: 'currency', currency: money.currency });
  const digits = f.resolvedOptions().maximumFractionDigits ?? 2;
  return f.format(money.minor ? n / 10 ** digits : n);
}

/** A cell as text: a list joined, an empty value blank, a number as Orrery shows it. */
const cell = (v: unknown, money?: Money): string => (v === null || v === undefined ? '' : typeof v === 'number' ? numberText(v, money) : Array.isArray(v) ? v.map((x) => cell(x, money)).filter(Boolean).join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** The saved queries the reader may open in the catalog, as the catalog lists them for them; none where the hub reads no catalog. */
export async function orreryQueries(ctx: AppContext, p: Principal): Promise<{ readonly id: string; readonly title: string }[]> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return [];
  const person = await personOf(ctx.db, p);
  const got = z.object({ queries: z.array(QuerySchema) }).parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/queries?for=${encodeURIComponent(person)}`));
  return got.queries.map((q) => ({ id: q.id, title: q.title }));
}

/** An Orrery saved query's first rows, as the catalog shapes them for the reader. */
export async function pinnedQuery(ctx: AppContext, p: Principal, id: string, size: WidgetSize): Promise<OrreryRows | Unread> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return { missing: 'this hub reads no Orrery catalog' };
  const started = Date.now();
  try {
    const person = await personOf(ctx.db, p);
    const limit = ORRERY_ROWS[size] ?? 8;
    const as = `for=${encodeURIComponent(person)}`;
    const [query, raw] = await Promise.all([catalogCall(ctx, p.orgId, setting, 'GET', `/v1/queries?${as}`, undefined, QUERY_WAIT_MS).then((r) => z.object({ queries: z.array(QuerySchema) }).parse(r).queries.find((q) => q.id === id)), catalogCall(ctx, p.orgId, setting, 'GET', `/v1/queries/${encodeURIComponent(id)}/run?shaped=true&limit=${limit}&${as}`, undefined, QUERY_WAIT_MS)]);
    const a = AnswerSchema.parse(raw);
    const href = setting.web ? { href: `${setting.web}/query/${encodeURIComponent(id)}` } : {};
    const title = query?.title ?? 'Orrery query';
    ctx.log.debug('widget.orrery.read', { query: id, rows: a.rows.length, kept: a.kept, ms: Date.now() - started });
    // A grouped query shows a row for each group, how many it holds, and its totals, as Orrery's own page does.
    if (a.groups?.length) {
      const groups = a.groups;
      const by = a.columns.find((c) => c.id === groups[0]!.column);
      const summed = a.columns.filter((c) => groups.some((g) => g.totals && c.id in g.totals));
      const columns = [columnOf(by ?? { id: groups[0]!.column, title: groups[0]!.column }), { id: 'rows', title: 'Rows' }, ...summed.map((c) => ({ id: c.id, title: c.title }))];
      return { title, ...href, columns, rows: groups.slice(0, limit).map((g, i) => ({ key: `${i}`, values: [cell(g.value), String(g.count), ...summed.map((c) => cell(g.totals?.[c.id], c.format))] })), kept: groups.length };
    }
    return { title, ...href, columns: a.columns.map(columnOf), rows: a.rows.slice(0, limit).map((r) => ({ key: r.key, values: r.values.map((v, i) => cell(v, a.columns[i]?.format)) })), kept: a.kept };
  } catch (err) {
    const error = (err as Error).name === 'TimeoutError' ? 'Orrery did not answer in time' : (err as Error).message;
    // A query the reader may not open, or that is gone, says so; one that did not answer is a failed read.
    if (err instanceof HttpError && err.status < 500) return { missing: error };
    ctx.log.warn('widget.orrery.failed', { query: id, error, ms: Date.now() - started });
    throw err;
  }
}
