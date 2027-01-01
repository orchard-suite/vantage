/**
 * A panel (VAN-5072): where its rows come from (`source`), how it draws
 * them (`view`), and how wide it sits. Its text form is the dashboard's
 * YAML, so an agent writes one with the five verbs:
 *
 *   - kind: panel
 *     title: Failed requests, core APIs
 *     width: 1/2
 *     source:
 *       trend: { blueprint: azure_app_service, field: failure_rate_trend, pick: [orders-api, billing-api] }
 *     view:
 *       show: line
 *
 * A source names exactly one of: `list` (one or more Orrery blueprints,
 * sorted and narrowed as in Orrery, read over the dashboard's range by the
 * date field `over` names, or by a date `x`), `trend` (one trend field of the
 * resources picked), `query` (a saved Orrery query's id), `ask` (a query
 * made in place, sent to Orrery as it stands), `dataset` (an Orrery
 * dataset's id), `vantage` (one of the hub's own numbers), `spend` (what AI
 * cost a scope and all under it), `note`
 * (Markdown), `items` (the hub's own items, by an item query), or `report`
 * (one section of an Orrery report's newest edition, as Markdown). Every
 * source is read as the person who opens the dashboard (ORC-1012). Pure.
 */
import { z } from 'zod';
import type { Range } from '../../dashboards/range.ts';
import { SHOWS, TELLS_ON, TONES, SPEND_WHAT, TOTALS, VANTAGE_METRICS, type Tell } from './names.ts';

const Id = z.string().trim().min(1).max(120);
/** A condition as Orrery's grid keeps it; Orrery checks it, and its answer says what is wrong. */
const Clause = z.record(z.string(), z.unknown());
const Sort = z.object({ field: Id, desc: z.boolean().optional() }).strict();

export const SourceSchema = z.union([
  z.object({ list: z.object({ blueprints: z.array(Id).min(1).max(8), where: z.array(Clause).max(20).optional(), sort: z.array(Sort).max(3).optional(), fields: z.array(Id).max(30).optional(), search: z.string().max(200).optional(), over: Id.optional() }).strict() }).strict(),
  z.object({ trend: z.object({ blueprint: Id, field: Id, pick: z.array(z.string().trim().min(1).max(200)).max(24) }).strict() }).strict(),
  z.object({ query: Id }).strict(),
  z.object({ ask: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ dataset: Id }).strict(),
  z.object({ vantage: z.enum(VANTAGE_METRICS) }).strict(),
  z.object({ spend: z.object({ scope: Id, what: z.enum(SPEND_WHAT) }).strict() }).strict(),
  z.object({ note: z.string().max(4000) }).strict(),
  z.object({ items: z.object({ query: z.string().trim().min(1).max(2000), fields: z.array(Id).max(30).optional(), sort: z.array(Sort).max(3).optional() }).strict() }).strict(),
  z.object({ report: z.object({ key: Id, section: z.string().trim().min(1).max(200) }).strict() }).strict(),
]);
export type PanelSource = z.infer<typeof SourceSchema>;
export type ItemsSource = Extract<PanelSource, { items: unknown }>['items'];

export const ViewSchema = z
  .object({
    show: z.enum(SHOWS),
    /** The column along x, or that names each slice. */
    x: Id.optional(),
    /** The column, or columns, of numbers drawn. */
    y: z.union([Id, z.array(Id).min(1).max(8)]).optional(),
    /** The column whose values split the numbers into series. */
    split: Id.optional(),
    total: z.enum(TOTALS).optional(),
    /** Said after each number. */
    unit: z.string().max(12).optional(),
    /** A gauge's most. */
    max: z.number().positive().optional(),
    /** How many rows a table, a list, or a grid shows, and how many slices or bars a chart keeps. */
    rows: z.number().int().min(1).max(200).optional(),
    /** The words a column reads by in place of its title, by its id, as a Grafana panel's display names. */
    names: z.record(Id, z.string().trim().min(1).max(60)).optional(),
    /** The words a value reads by, keyed by how it reads without them (`Yes`, `None`, `saas`), as a Grafana panel's value mappings. */
    values: z.record(z.string().min(1).max(120), z.string().trim().min(1).max(60)).optional(),
    /** Along a person column of an items panel: every member of this team, by its slug, first, those with nothing at zero. */
    team: z.string().trim().min(1).max(80).optional(),
    /** The column whose first row's text reads under a number, or as a line under a table or a grid; it is not shown as data. */
    caption: Id.optional(),
    /** The column whose first row's text reads beside a number as its change. */
    delta: Id.optional(),
    /** The column whose value picks a number's light by `tones`, or whose cells wear a dot of their tone in a table or a grid. */
    light: Id.optional(),
    /** What each value of the `light` column means, keyed by how the value reads. */
    tones: z.record(z.string().min(1).max(120), z.enum(TONES)).optional(),
    /** The column a chart draws as a dashed line at each x, the value it should reach, or that holds each row's limit on `meters`; it is not drawn as a series. */
    target: Id.optional(),
    /** What each value a chart draws means, by how it reads (a series, a slice, or a bar): a tone, or a hex color of its own. It wins over what the value's field says. */
    colors: z.record(z.string().min(1).max(120), z.union([z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'a color is a hex color (#rgb or #rrggbb) or a tone: good, warn, bad, or info'), z.enum(TONES)])).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    for (const tell of Object.keys(TELLS_ON) as Tell[]) {
      const on: readonly string[] = TELLS_ON[tell];
      if (v[tell] !== undefined && !on.includes(v.show)) ctx.addIssue({ code: 'custom', path: [tell], message: `${tell} draws on ${on.join(', ')}, not on ${v.show}` });
    }
    if (v.tones && v.light === undefined) ctx.addIssue({ code: 'custom', path: ['tones'], message: 'tones say what the light column means: name that column with light' });
    if (v.light !== undefined && !v.tones) ctx.addIssue({ code: 'custom', path: ['light'], message: 'light reads its column by tones: name each value\'s tone, such as tones: { Behind: bad }' });
  });
export type PanelView = z.infer<typeof ViewSchema>;

export interface PanelSpec {
  readonly source: PanelSource;
  readonly view: PanelView;
  /** The time it reads over in place of the dashboard's, as a Grafana panel's own time range does. */
  readonly range?: Range;
}
