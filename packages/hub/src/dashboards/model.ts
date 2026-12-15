/**
 * A dashboard (VAN-5058 as VAN-5059 point 5 amends it): a tab beside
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
 * The order of the list is the order on the page. A space's page opens on
 * its Overview, the dashboard at `overview` (VAN-5059 point 12): the hub
 * lays it out from what the space holds until its owner changes it. Pure.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import { badRequest } from '../http.ts';
import { isWidgetKind, sizeOf, WIDGET_SIZES, WIDGETS, type SpaceKind, type WidgetKind, type WidgetSize } from '../widgets/kinds.ts';

export const DASHBOARDS = 'dashboards';
export const DASHBOARD_SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** The most widgets one dashboard holds: each is read when the tab opens. */
export const MOST_WIDGETS = 40;

export interface DashboardWidget {
  readonly kind: WidgetKind;
  readonly size: WidgetSize;
  /** What a kind that points at one thing shows: an item's key, a program's scope id, or an Orrery saved query's id. */
  readonly ref?: string;
}

/** The slug of a space's Overview, the dashboard its page opens on; no other dashboard takes it. */
export const OVERVIEW = 'overview';
export const OVERVIEW_NAME = 'Overview';

/** The hub's layout of a space's Overview until its owner changes it: each part the space has, its health and work across the top. */
export function overviewLayout(holds: { readonly goals: boolean; readonly work: boolean }): DashboardWidget[] {
  const w = (kind: SpaceKind, size: WidgetSize): DashboardWidget => ({ kind, size });
  return [w('space-health', 'l'), ...(holds.work ? [w('space-work', 'l')] : []), ...(holds.goals ? [w('space-goals', 'm')] : []), w('space-decided', 'm'), ...(holds.work ? [w('space-next', 'm'), w('space-agents', 'm'), w('space-orders', 'm')] : []), w('space-docs', 'l')];
}

const REF_ASK = { item: 'an item key, such as SHOP-12', program: "a program's scope id", orrery: "an Orrery saved query's id", action: "an Orrery action's id", space: "a space's slug" } as const;

export interface DashboardText {
  readonly name: string;
  readonly widgets: readonly DashboardWidget[];
}

const WidgetInSchema = z.object({ kind: z.string(), size: z.enum(WIDGET_SIZES).optional(), ref: z.union([z.string(), z.number()]).optional() }).strict();
export type WidgetIn = z.infer<typeof WidgetInSchema>;
const TextSchema = z.object({ name: z.string().trim().min(1).max(120), widgets: z.array(WidgetInSchema).max(MOST_WIDGETS).nullish() }).strict();

/** One widget as a dashboard keeps it: a kind the catalog has, at a size it offers, pointing at one thing exactly when its kind takes one. */
export function checkWidget(w: WidgetIn, at = 'a widget'): DashboardWidget {
  if (!isWidgetKind(w.kind)) throw badRequest(`${at} is a kind no widget has: ${w.kind}; the kinds are ${Object.keys(WIDGETS).join(', ')}`);
  const info = WIDGETS[w.kind];
  if (w.size && !info.sizes.includes(w.size)) throw badRequest(`${at}: ${info.name} comes in ${info.sizes.join(', ')}, not ${w.size}`);
  const size = sizeOf(w.kind, w.size);
  const ref = w.ref === undefined ? '' : String(w.ref).trim();
  if (info.ref && !info.here && !ref) throw badRequest(`${at}: ${info.name} names what it shows in ref: ${REF_ASK[info.ref]}`);
  if (!info.ref && ref) throw badRequest(`${at}: ${info.name} shows the reader's own, so it takes no ref`);
  if (ref.length > 200) throw badRequest(`${at}: its ref is longer than 200 characters`);
  return { kind: w.kind, size, ...(ref ? { ref: info.ref === 'item' ? ref.toUpperCase() : ref } : {}) };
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
  return { name: got.data.name, widgets: (got.data.widgets ?? []).map((w, i) => checkWidget(w, `widget ${i + 1}`)) };
}

export function dashboardText(d: DashboardText): string {
  return stringify({ name: d.name, widgets: d.widgets.map((w) => ({ kind: w.kind, size: w.size, ...(w.ref ? { ref: w.ref } : {}) })) });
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
export const sameWidget = (a: Pick<DashboardWidget, 'kind' | 'ref'>, b: Pick<DashboardWidget, 'kind' | 'ref'>): boolean => a.kind === b.kind && (a.ref ?? '') === (b.ref ?? '');
