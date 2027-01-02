/**
 * A panel's Orrery sources (VAN-5072, ORY-5021): a blueprint's list, the
 * trend field of picked resources, a saved query, a query made in place,
 * and a dataset over the dashboard's range (ORY-3012). Each is read as the
 * person who opens the dashboard, through the catalog's `for=`, never with
 * the hub's own reach (ORC-1012), and answers one Frame.
 */
import { z } from 'zod';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { catalogAsk, type CatalogAsk } from '../../catalog/setting.ts';
import { catalogCall } from '../../catalog/ask.ts';
import { HttpError } from '../../http.ts';
import { personOf } from '../../standards/steward.ts';
import { RANGE_MS, type Range } from '../../dashboards/range.ts';
import type { Frame, FrameColumn, Money } from './frame.ts';
import { isChartKind } from '@vantage/render/chart';
import { addedFrame, addUpOf, totalsOf } from './added.ts';
import { meansOf } from './meanings.ts';
import { refuseAddedUp, toldColumns } from './tells.ts';
import { ysOf } from './names.ts';
import type { PanelView } from './spec.ts';

/** How long a panel waits for Orrery: as long as Orrery's own page would take. */
export const PANEL_WAIT_MS = 10_000;
/** The most rows a panel reads; its view shows fewer. */
export const PANEL_ROWS = 500;
/** How many resources a trend charts when its choice is left at All. */
const ALL_PICKS = 8;

const BoundSchema = z.union([z.number(), z.object({ column: z.string() })]);
const BudgetSchema = z.object({ max: BoundSchema.optional(), min: BoundSchema.optional() });
const MoneySchema = z.object({ kind: z.literal('currency'), currency: z.string(), minor: z.boolean().optional() });
/** What each value of a field is colored, by value, where the field says (Orrery's `colors`). */
export const ColorsSchema = z.record(z.string(), z.string()).optional().catch(undefined);
const AnswerSchema = z
  .object({
    columns: z.array(z.object({ id: z.string(), title: z.string(), kind: z.string().optional(), format: MoneySchema.optional().catch(undefined), light: z.object({ of: z.string().optional() }).loose().optional().catch(undefined), budget: BudgetSchema.optional().catch(undefined), colors: ColorsSchema }).loose()),
    rows: z.array(z.object({ blueprint: z.string().optional(), key: z.string(), values: z.array(z.unknown()) }).loose()),
    kept: z.number(),
    groups: z.array(z.object({ column: z.string(), value: z.unknown(), count: z.number(), totals: z.record(z.string(), z.unknown()).optional() }).loose()).optional(),
  })
  .loose();
type Answer = z.infer<typeof AnswerSchema>;
/** A query's rows as read, before any view: every row its sources match, up to Orrery's own bound. */
const RowsSchema = z.object({ columns: z.array(z.object({ id: z.string(), title: z.string() }).loose()), rows: z.array(z.object({ values: z.array(z.unknown()) }).loose()) }).loose();
const EntitySchema = z.object({ key: z.string(), title: z.string(), fields: z.record(z.string(), z.unknown()) }).loose();
const FieldSchema = z.object({ id: z.string().optional(), type: z.string().optional(), title: z.string().optional(), format: MoneySchema.optional().catch(undefined), light: z.string().optional().catch(undefined), colors: ColorsSchema }).loose();
const BlueprintSchema = z.object({ id: z.string(), title: z.string(), fields: z.union([z.record(z.string(), FieldSchema), z.array(FieldSchema)]).optional() }).loose();

/** The catalog as one person reads it: each call carries `for=` with their address. */
export interface Reader {
  readonly setting: CatalogAsk;
  readonly call: (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<unknown>;
  /** Orrery's page at a path, where the hub knows Orrery's address. */
  readonly page: (path: string) => string | undefined;
}

/** The catalog as this person reads it, each call waiting at most `waitMs`; none when the hub reads no catalog. */
export async function readerFor(ctx: AppContext, p: Principal, waitMs: number = PANEL_WAIT_MS): Promise<Reader | undefined> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return undefined;
  const as = `for=${encodeURIComponent(await personOf(ctx.db, p))}`;
  return {
    setting,
    call: (method, path, body) => catalogCall(ctx, p.orgId, setting, method, `${path}${path.includes('?') ? '&' : '?'}${as}`, body, waitMs),
    page: (path) => (setting.web ? `${setting.web}${path}` : undefined),
  };
}

/** What the catalog refuses a person is nothing to them; a catalog that fails says so. */
export async function asThey<T>(read: () => Promise<T>, none: T): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) return none;
    throw err;
  }
}

export const entityPage = (r: Reader, blueprint: string, key: string): string | undefined => r.page(`/entities/${encodeURIComponent(blueprint)}/${encodeURIComponent(key)}`);

/** A shaped answer as a frame; a grouped answer is a row for each group, its count, and its totals, as Orrery's own page shows it. */
export function answerFrame(r: Reader, a: Answer): Frame {
  // A light says so, and which number it judges (ORC-1015), so the page draws it beside that number.
  const col = (c: Answer['columns'][number]): FrameColumn => ({ id: c.id, title: c.title, ...(c.light ? { kind: 'light', ...(c.light.of ? { lights: c.light.of } : {}) } : c.kind ? { kind: c.kind } : {}), ...(c.format ? { money: c.format as Money } : {}), ...(c.budget ? { budget: c.budget } : {}), ...meansOf(c.colors) });
  if (a.groups?.length) {
    const groups = a.groups;
    const by = a.columns.find((c) => c.id === groups[0]!.column);
    const summed = a.columns.filter((c) => groups.some((g) => g.totals && c.id in g.totals));
    return {
      columns: [by ? col(by) : { id: groups[0]!.column, title: groups[0]!.column }, { id: 'rows', title: 'Rows', kind: 'number' }, ...summed.map(col)],
      rows: groups.map((g, i) => ({ key: `${i}`, values: [g.value, g.count, ...summed.map((c) => g.totals?.[c.id] ?? null)] })),
      kept: groups.length,
    };
  }
  return {
    columns: a.columns.map(col),
    rows: a.rows.map((row) => {
      const href = row.blueprint ? entityPage(r, row.blueprint, row.key) : undefined;
      return { key: row.key, ...(href ? { href } : {}), values: row.values };
    }),
    kept: a.kept,
  };
}

/** A query made in place, asked of Orrery as the person, shaped by its own view. */
export async function askQuery(r: Reader, spec: unknown, limit = PANEL_ROWS): Promise<{ readonly frame: Frame; readonly answer: Answer }> {
  const answer = AnswerSchema.parse(await r.call('POST', `/v1/query?shaped=true&limit=${limit}`, spec));
  return { frame: answerFrame(r, answer), answer };
}

/** A saved query, run as the person, with its title. */
export async function savedQuery(r: Reader, id: string, limit = PANEL_ROWS): Promise<{ readonly frame: Frame; readonly answer: Answer; readonly title: string; readonly href?: string }> {
  const [list, raw] = await Promise.all([r.call('GET', '/v1/queries'), r.call('GET', `/v1/queries/${encodeURIComponent(id)}/run?shaped=true&limit=${limit}`)]);
  const title = z.object({ queries: z.array(z.object({ id: z.string(), title: z.string() }).loose()) }).parse(list).queries.find((q) => q.id === id)?.title ?? 'Orrery query';
  const answer = AnswerSchema.parse(raw);
  const href = r.page(`/query/${encodeURIComponent(id)}`);
  return { frame: answerFrame(r, answer), answer, title, ...(href ? { href } : {}) };
}

/** A blueprint as the person may see it: its title, and its fields in order, each with its type. */
export async function blueprintOf(r: Reader, id: string): Promise<{ readonly title: string; readonly fields: readonly { readonly id: string; readonly title: string; readonly type: string; readonly money?: Money | undefined; readonly light?: string | undefined; readonly colors?: Readonly<Record<string, string>> | undefined }[] }> {
  const bp = BlueprintSchema.parse(await r.call('GET', `/v1/blueprints/${encodeURIComponent(id)}`));
  const raw = bp.fields ?? {};
  // A field that holds the light of another's budget reads as a light (ORC-1015).
  const one = (k: string, f: z.infer<typeof FieldSchema>) => ({ id: k, title: f.title ?? k, type: f.light ? 'light' : (f.type ?? 'string'), ...(f.format ? { money: f.format } : {}), ...(f.light ? { light: f.light } : {}), ...(f.colors ? { colors: f.colors } : {}) });
  const fields = Array.isArray(raw) ? raw.map((f) => one(f.id ?? '', f)) : Object.entries(raw).map(([k, f]) => one(k, f));
  return { title: bp.title, fields: fields.filter((f) => f.id) };
}

/** The columns a list shows when its panel names none: the title, then the blueprint's first plain fields. */
const LIST_TYPES = new Set(['string', 'number', 'integer', 'enum', 'boolean', 'datetime', 'date', 'currency', 'light', 'person', 'url']);
const LIST_COLUMNS = 7;
const DATED = new Set(['datetime', 'date']);

/** A list as a panel asks for it: its blueprints, conditions, order, columns, words, and the date field it reads the range by. */
type ListAsk = { readonly blueprints: readonly string[]; readonly where?: readonly Record<string, unknown>[] | undefined; readonly sort?: readonly { readonly field: string; readonly desc?: boolean | undefined }[] | undefined; readonly fields?: readonly string[] | undefined; readonly search?: string | undefined; readonly over?: string | undefined };

/**
 * One or more blueprints, narrowed and sorted as in Orrery, as one query with a source each. A view that adds rows up
 * has Orrery add them over every row (`added.ts`) and answers the view that shapes what came back. A chart along a
 * date reads every row inside the range, only the columns it draws: Orrery groups a date by its moment, never its day.
 */
export async function listQuery(r: Reader, list: ListAsk, limit = PANEL_ROWS, over?: { readonly field: string; readonly range: Range }, view?: PanelView) {
  const first = await blueprintOf(r, list.blueprints[0]!);
  const shown = list.fields?.length ? ['title', ...list.fields.filter((f) => f !== 'title')] : ['title', ...first.fields.filter((f) => LIST_TYPES.has(f.type) && f.id !== 'title').slice(0, LIST_COLUMNS - 1).map((f) => f.id)];
  // What the view draws by is read too, whether or not the list shows it.
  const drawn = view ? [view.x, view.split, ...ysOf(view), ...toldColumns(view)].filter((c): c is string => c !== undefined && c !== 'rows') : [];
  // A column the list is sorted by is read too: Orrery sorts only by a column of its answer.
  const columns = [...new Set([...shown, ...drawn, ...(list.sort ?? []).map((x) => x.field)])];
  const dated = (id: string): boolean => first.fields.some((f) => f.id === id && DATED.has(f.type));
  // A view along a date field reads only the rows inside the dashboard's range, and Orrery cuts them.
  const range = over && dated(over.field) ? [{ field: over.field, op: 'within', value: `${Math.max(1, Math.round(RANGE_MS[over.range] / 86_400_000))}d` }] : [];
  const add = view ? addUpOf(view, dated) : undefined;
  if (add && view) refuseAddedUp(view, add.group);
  const along = view && !add && isChartKind(view.show) && view.x !== undefined && dated(view.x);
  const sort = (list.sort ?? []).map((s) => ({ column: s.field, ...(s.desc ? { desc: true } : {}) }));
  const shape = { ...(sort.length ? { sort } : {}), ...(add?.group.length ? { group: add.group } : {}), ...(add && Object.keys(totalsOf(add)).length ? { totals: totalsOf(add) } : {}) };
  const spec = { sources: list.blueprints.map((b) => ({ blueprint: b, clauses: [...(list.where ?? []).map(asWritten), ...range], ...(list.search ? { search: list.search } : {}) })), columns, ...(Object.keys(shape).length ? { view: shape } : {}) };
  const href = list.blueprints.length === 1 ? r.page(`/entities/${encodeURIComponent(list.blueprints[0]!)}`) : undefined;
  const title = list.blueprints.length === 1 ? first.title : `${first.title} and ${list.blueprints.length - 1} more`;
  if (add && view) {
    // Orrery adds every row up, so the answer needs none of them.
    const answer = await r.call('POST', '/v1/query?shaped=true&limit=1', spec);
    return { ...addedFrame(answer, add, view), title, ...(href ? { href } : {}), ...(range.length ? { ranged: true } : {}) };
  }
  if (along) {
    // Every row, as read and unshaped, of only the columns the chart draws.
    const raw = RowsSchema.parse(await r.call('POST', '/v1/query', { ...spec, columns: drawn }));
    // Plain rows name no column's kind or format, so each comes from the blueprint: money then reads as money.
    const field = new Map(first.fields.map((f) => [f.id, f]));
    const column = (c: { readonly id: string; readonly title: string }): FrameColumn => {
      const f = field.get(c.id);
      return { id: c.id, title: c.title, ...(f ? { kind: f.type } : {}), ...(f?.money ? { money: f.money } : {}), ...(f?.light ? { lights: f.light } : {}), ...meansOf(f?.colors) };
    };
    const frame: Frame = { columns: raw.columns.map(column), rows: raw.rows.map((row, i) => ({ key: `${i}`, values: row.values })), kept: raw.rows.length };
    return { frame, title, ...(href ? { href } : {}), ...(range.length ? { ranged: true } : {}) };
  }
  const got = await askQuery(r, spec, limit);
  // A column read only to sort by is not shown.
  const sortedOnly = new Set(sort.map((x) => x.column).filter((c) => !shown.includes(c) && !drawn.includes(c)));
  return { ...(sortedOnly.size ? withoutColumns(got, sortedOnly) : got), title, ...(href ? { href } : {}), ...(range.length ? { ranged: true } : {}) };
}

/** An answer and its frame without the columns named. */
function withoutColumns(got: { readonly frame: Frame; readonly answer: Answer }, drop: ReadonlySet<string>): { readonly frame: Frame; readonly answer: Answer } {
  const keep = got.answer.columns.map((c, i) => (drop.has(c.id) ? -1 : i)).filter((i) => i >= 0);
  const pick = <T,>(values: readonly T[]): T[] => keep.map((i) => values[i]!);
  return {
    frame: { ...got.frame, columns: pick(got.frame.columns), rows: got.frame.rows.map((row) => ({ ...row, values: pick(row.values) })) },
    answer: { ...got.answer, columns: pick(got.answer.columns), rows: got.answer.rows.map((row) => ({ ...row, values: pick(row.values) })) },
  };
}

/** A condition as Orrery's grid writes it, whose value is always text: a list as JSON, a number or a yes or no as its word. */
function asWritten(c: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const v = c['value'];
  return v === undefined || typeof v === 'string' ? { ...c } : { ...c, value: Array.isArray(v) ? JSON.stringify(v) : String(v) };
}

/** How each column of one blueprint's list shares out, for the chips under Orrery's grid. */
export async function distributionOf(r: Reader, blueprint: string): Promise<unknown> {
  const got = z.object({ distribution: z.unknown().optional() }).loose().parse(await r.call('GET', `/v1/entities?blueprint=${encodeURIComponent(blueprint)}&distribution=only`));
  return got.distribution;
}

/** One trend field of the resources picked, each read as the person: a row for each, its title and its trend. */
export async function trendRows(r: Reader, t: { readonly blueprint: string; readonly field: string; readonly pick: readonly string[] }): Promise<{ readonly frame: Frame; readonly title: string; readonly href?: string }> {
  // Nothing picked charts the first of the blueprint, as a choice left at All does.
  const pick = t.pick.length ? t.pick : z.object({ entities: z.array(z.object({ key: z.string() }).loose()) }).loose().parse(await r.call('GET', `/v1/entities?blueprint=${encodeURIComponent(t.blueprint)}&limit=${ALL_PICKS}&fields=title`)).entities.map((e) => e.key);
  const [bp, ...got] = await Promise.all([blueprintOf(r, t.blueprint), ...pick.map((key) => r.call('GET', `/v1/entities/${encodeURIComponent(t.blueprint)}/${encodeURIComponent(key)}`).then((e) => EntitySchema.parse(e), () => undefined))]);
  const field = bp.fields.find((f) => f.id === t.field);
  const rows = got.flatMap((e) => {
    if (!e) return [];
    const href = entityPage(r, t.blueprint, e.key);
    return [{ key: e.key, ...(href ? { href } : {}), values: [e.title, e.fields[t.field] ?? null] }];
  });
  const href = r.page(`/entities/${encodeURIComponent(t.blueprint)}`);
  return { frame: { columns: [{ id: 'title', title: bp.title }, { id: t.field, title: field?.title ?? t.field, kind: 'trend' }], rows, kept: rows.length }, title: `${field?.title ?? t.field}, ${bp.title}`, ...(href ? { href } : {}) };
}

/** A dataset, every column, over the dashboard's range where it takes one (ORY-3012). */
export async function datasetRows(r: Reader, id: string, range: Range, limit = PANEL_ROWS) {
  const sets = z.object({ datasets: z.array(z.object({ id: z.string(), title: z.string(), columns: z.array(z.object({ id: z.string() }).loose()), range: z.unknown().optional() }).loose()) }).parse(await r.call('GET', '/v1/datasets'));
  const set = sets.datasets.find((d) => d.id === id);
  if (!set) throw new DatasetMissing(`Orrery has no dataset ${id} you may read`);
  // A dataset over time reads the span back from now, and Orrery picks the step (ORY-3012).
  const over = set.range ? { range: { from: `${Math.round(RANGE_MS[range] / 3_600_000)}h` } } : {};
  const got = await askQuery(r, { sources: [{ blueprint: `$data:${id}`, clauses: [] }], columns: set.columns.map((c) => c.id), ...over }, limit);
  return { ...got, title: set.title };
}

/** A dataset the reader may not read, or that is gone. */
export class DatasetMissing extends Error {}
