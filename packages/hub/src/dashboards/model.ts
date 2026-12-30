/**
 * A dashboard (VAN-5058, with VAN-5059 point 5): a tab beside
 * Today that its person lays out, a name and widgets in order, each with
 * its size and, for a kind that points at one thing, what it points at.
 * Its text form is the same list as YAML, so an agent reads and changes it
 * with the five verbs at `<workspace>/dashboards/<slug>`:
 *
 *   name: Launch
 *   widgets:
 *     - kind: asks
 *       size: m
 *     - kind: item
 *       size: s
 *       ref: SHOP-12
 *
 * A panel (VAN-5072) names its source and view in place of a size, and
 * any widget may carry a title and a subtitle; a dashboard may name the
 * time range its numbers are read over, and choices at its top
 * (`range`, `vars`). A panel may name its own `range`, which it reads
 * over in place of the dashboard's.
 *
 * The order of the list is the order on the page. A space's page opens on
 * its Overview, the dashboard at `overview` (VAN-5059 point 12): the hub
 * lays it out from what the space holds until its owner changes it. Pure.
 */
import { tileRefProblem } from '../widgets/tiles.ts';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import { RANGES, type DashboardFilters } from './range.ts';
import { badRequest } from '../http.ts';
import { isWidgetKind, sizeOf, WIDGET_SIZES, WIDGETS, type SpaceKind, type WidgetKind, type WidgetSize } from '../widgets/kinds.ts';
import { SourceSchema, ViewSchema, type PanelSpec } from '../widgets/panel/spec.ts';
import { viewFor, WIDTHS, type Width } from '../widgets/panel/names.ts';

export const DASHBOARDS = 'dashboards';
export const DASHBOARD_SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** The most widgets one dashboard reads as it opens. A heading reads nothing, so it does not count toward them. */
const MOST_READ = 40;
/** The most of both. */
const MOST_WIDGETS = 80;

export interface DashboardWidget {
  readonly kind: WidgetKind;
  readonly size: WidgetSize;
  /** What a kind that points at one thing shows: an item's key, a program's scope id, or an Orrery saved query's id. */
  readonly ref?: string;
  /** The words over it in place of its kind's name, and the line under them (VAN-5072); both optional. A section's title is its heading. */
  readonly title?: string;
  readonly subtitle?: string;
  /** How wide a panel sits on the twelve columns. */
  readonly width?: Width;
  /** A panel's source and view. */
  readonly panel?: PanelSpec;
}

/** The slug of a space's Overview, the dashboard its page opens on; no other dashboard takes it. */
export const OVERVIEW = 'overview';
export const OVERVIEW_NAME = 'Overview';

/**
 * The hub's layout of a space's Overview until its owner changes it
 * (VAN-5059 point 12): its next moves in the main column, and beside
 * them its two weeks, its lineup, its goals, what it decided, the scopes
 * under it, and its library, each read from the page it links to; then,
 * under both, how it is going in full and the ways to start something
 * new (VAN-5067: the page's header carries the health word and its first
 * sentence). A space that holds no
 * work of its own shows, where its lineup would be, the work on its lineup that
 * other spaces hold when its own runs in another tracker, then the
 * scopes under it.
 */
export function overviewLayout(holds: { readonly goals: boolean; readonly work: boolean }): DashboardWidget[] {
  const w = (kind: SpaceKind, size: WidgetSize, title?: string): DashboardWidget => ({ kind, size, ...(title ? { title } : {}) });
  const under = w('space-under', 's');
  return [
    w('space-moves', 'l'),
    w('space-pulse', 's'),
    ...(holds.work ? [w('space-next', 's', 'Lineup')] : [w('space-next', 's'), under]),
    ...(holds.goals ? [w('space-goals', 's', 'Goals')] : []),
    w('space-decided', 's'),
    ...(holds.work ? [under] : []),
    w('space-docs', 's', 'Library'),
    w('space-health', 'l'),
    w('space-start', 'l'),
  ];
}

const REF_ASK = { item: 'an item key, such as SHOP-12', program: "a program's scope id", orrery: "an Orrery saved query's id", report: "an Orrery report's key", action: "an Orrery action's id", space: "a space's slug", analytics: "one of Analytics' numbers at a zoom, such as shipped@~" } as const;

export interface DashboardText extends DashboardFilters {
  readonly name: string;
  readonly widgets: readonly DashboardWidget[];
}

export const WidgetInSchema = z
  .object({
    kind: z.string(),
    size: z.enum(WIDGET_SIZES).optional(),
    ref: z.union([z.string(), z.number()]).optional(),
    title: z.string().trim().max(120).optional(),
    subtitle: z.string().trim().max(200).optional(),
    width: z.enum(WIDTHS).optional(),
    source: SourceSchema.optional(),
    view: ViewSchema.optional(),
    range: z.enum(RANGES).optional(),
  })
  .strict();
export type WidgetIn = z.infer<typeof WidgetInSchema>;
/** Every widget of one dashboard, in order. */
export const WidgetsInSchema = z
  .array(WidgetInSchema)
  .max(MOST_WIDGETS)
  .refine((ws) => ws.filter((w) => w.kind !== 'section').length <= MOST_READ, `a dashboard holds at most ${MOST_READ} widgets beside its section headings; move some to a second dashboard`);
export const VarSchema = z.object({ id: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, 'a choice\'s id is lower case letters, digits, and _, starting with a letter'), title: z.string().trim().min(1).max(60), blueprint: z.string().trim().min(1).max(120) }).strict();
export const FiltersSchema = z.object({ range: z.enum(RANGES).optional(), vars: z.array(VarSchema).max(6).optional() }).strict();
const TextSchema = z.object({ name: z.string().trim().min(1).max(120), widgets: WidgetsInSchema.nullish() }).merge(FiltersSchema).strict();

/** One widget as a dashboard keeps it: a kind the catalog has, at a size it offers, pointing at one thing exactly when its kind takes one. */
export function checkWidget(w: WidgetIn, at = 'a widget'): DashboardWidget {
  if (!isWidgetKind(w.kind)) throw badRequest(`${at} is a kind no widget has: ${w.kind}; the kinds are ${Object.keys(WIDGETS).join(', ')}`);
  const info = WIDGETS[w.kind];
  if (w.size && !info.sizes.includes(w.size)) throw badRequest(`${at}: ${info.name} comes in ${info.sizes.join(', ')}, not ${w.size}`);
  const size = sizeOf(w.kind, w.size);
  const ref = w.ref === undefined ? '' : String(w.ref).trim();
  if (info.ref && !info.here && !ref) throw badRequest(`${at}: ${info.name} names what it shows in ref: ${REF_ASK[info.ref]}`);
  const tile = info.ref === 'analytics' ? tileRefProblem(ref) : undefined;
  if (tile) throw badRequest(`${at}: ref ${tile}`);
  if (!info.ref && ref) throw badRequest(`${at}: ${info.name} shows the reader's own, so it takes no ref`);
  if (ref.length > 200) throw badRequest(`${at}: its ref is longer than 200 characters`);
  const panel = w.kind === 'panel';
  if (panel && !w.source) throw badRequest(`${at}: a panel names its source: list, trend, query, ask, dataset, vantage, spend, items, report, or note`);
  if (!panel && (w.source || w.view || w.width || w.range)) throw badRequest(`${at}: only a panel takes a source, a view, a width, or a range; ${info.name} shows what its kind shows, at its size`);
  if (w.kind === 'section' && !w.title) throw badRequest(`${at}: a section is its title`);
  const words = { ...(w.title ? { title: w.title } : {}), ...(w.subtitle ? { subtitle: w.subtitle } : {}) };
  if (panel) return { kind: w.kind, size, ...words, width: w.width ?? '1/2', panel: { source: w.source!, view: w.view ?? viewFor(w.source!), ...(w.range ? { range: w.range } : {}) } };
  return { kind: w.kind, size, ...(ref ? { ref: info.ref === 'item' ? ref.toUpperCase() : ref } : {}), ...words };
}

/** A dashboard's text, checked; widgets that break a rule are refused, never dropped. */
export function parseDashboardText(text: string): DashboardText {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (err) {
    throw badRequest(`a dashboard is YAML: ${(err as Error).message.split('\n')[0]}`);
  }
  const got = TextSchema.safeParse(raw);
  if (!got.success) throw badRequest(`a dashboard has a name and its widgets, each with a kind, a size, and a ref for a kind that points at one thing: ${got.error.issues.map((i) => `${i.path.join('.') || 'the text'} ${i.message}`).join('; ')}`);
  return { name: got.data.name, ...filtersOf(got.data), widgets: (got.data.widgets ?? []).map((w, i) => checkWidget(w, `widget ${i + 1}`)) };
}

/** One widget given as its text, checked as a dashboard's text checks it. */
export function widgetOfText(text: string): WidgetIn {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (err) {
    throw badRequest(`a widget is YAML: ${(err as Error).message.split('\n')[0]}`);
  }
  const got = WidgetInSchema.safeParse(raw);
  if (!got.success) throw badRequest(`that widget: ${got.error.issues.map((i) => `${i.path.join('.') || 'the text'} ${i.message}`).join('; ')}`);
  return got.data;
}

/** A dashboard's filters, only those it sets. */
export const filtersOf = (f: { readonly range?: DashboardFilters['range'] | undefined; readonly vars?: DashboardFilters['vars'] | undefined }): DashboardFilters => ({ ...(f.range ? { range: f.range } : {}), ...(f.vars?.length ? { vars: f.vars } : {}) });

/** One widget as its text says it: what it sets, in the order a person reads it. */
export function widgetText(w: DashboardWidget): WidgetIn {
  if (w.panel) return { kind: w.kind, ...(w.title ? { title: w.title } : {}), ...(w.subtitle ? { subtitle: w.subtitle } : {}), ...(w.width ? { width: w.width } : {}), ...(w.panel.range ? { range: w.panel.range } : {}), source: w.panel.source, view: w.panel.view };
  return { kind: w.kind, size: w.size, ...(w.ref ? { ref: w.ref } : {}), ...(w.title ? { title: w.title } : {}), ...(w.subtitle ? { subtitle: w.subtitle } : {}) };
}

export function dashboardText(d: DashboardText): string {
  return stringify({ name: d.name, ...filtersOf(d), widgets: d.widgets.map(widgetText) });
}

/** A slug from a name: lower case letters, digits, and dashes. */
export function slugOf(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'dashboard'
  );
}

/** Whether two widgets are the same widget: one kind, pointing at one thing. A dashboard holds each once. */
export const sameWidget = (a: DashboardWidget, b: DashboardWidget): boolean => (a.panel || b.panel || a.kind === 'section' ? JSON.stringify(widgetText(a)) === JSON.stringify(widgetText(b)) : a.kind === b.kind && (a.ref ?? '') === (b.ref ?? ''));
