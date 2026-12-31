/**
 * The Analytics tab (VAN-3081): the answer `analytics/<zoom>` gives, laid
 * out for the app to draw (views/analytics.tsx). One picker steps between
 * zooms (the workspace or program it opened on, every workspace the reader
 * belongs to, and the estate for Platform admins and org readers), one switch
 * between everyone's facts and the reader's own, and the week steps back
 * and forth. Tiles, items shipped a day by workspace, claim to shipped by
 * size, and the breakdowns, every count over what the reader may open.
 * Commits on default branches show as context (VAN-3098); a person's own
 * count only beside their other numbers by person (VAN-3094). A workspace
 * draws it on its Analytics tab, any zoom at /analytics/<zoom>.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayText } from '../day.ts';
import { tookText } from '../tracking/runs-text.ts';
import { TABLES } from '../analytics/tables.ts';
import { readsEstate } from '../authz.ts';
import { analyticsOf, lensOf, lensPart, zoomOf, type AnalyticsAnswer, type Lens, type Part, type Row } from '../analytics/read.ts';
import { weeksText } from '../people/load.ts';
import { NO_ASKER, reachNote } from '../analytics/text.ts';
import type { Counted } from '../searches/read.ts';
import { utilizationOf, windowOf, type TimeAnswer } from '../time/utilization.ts';
import { useText } from '../time/utilization-text.ts';
import { costModel, type CostModel } from './analytics-cost.ts';
import type { TileId } from '../widgets/tiles.ts';

/** The address of this view at a zoom and a lens part. */
export type AnalyticsHref = (zoom: string, part: string) => string;

/** Where /analytics/<zoom> draws, and a workspace's tab draws its own zoom. */
export const analyticsHref = (tab?: { readonly zoom: string; readonly base: string }): AnalyticsHref => (zoom, part) => (tab && zoom === tab.zoom ? `${tab.base}${tab.base.includes('?') ? '&' : '?'}p=${encodeURIComponent(part)}` : `/analytics/${encodeURIComponent(zoom)}?p=${encodeURIComponent(part)}`);

export interface AnalyticsView {
  readonly answer: AnalyticsAnswer;
  /** The zoom the reader came from: a workspace or a scope; absent at ~ and estate. */
  readonly home?: { readonly id: string; readonly name: string };
  readonly estate: boolean;
  /** The week's hours from the time system, when one is connected (VAN-3097). */
  readonly time?: TimeAnswer;
}

/** A zoom's answer for a lens part, and the zooms its picker offers. */
export async function analyticsView(ctx: AppContext, p: Principal, id: string, part: string | undefined): Promise<AnalyticsView> {
  const zoom = await zoomOf(ctx, p, id);
  const answer = await analyticsOf(ctx, p, zoom, lensOf(part));
  const time = await utilizationOf(ctx, p, zoom, windowOf(`week:${answer.lens.week}`));
  return { answer, ...(time.sources.length ? { time } : {}), ...(zoom.kind === 'workspace' || zoom.kind === 'scope' ? { home: { id: zoom.id, name: zoom.name } } : {}), estate: readsEstate(p) };
}

/** One choice of a switch: its words, where it goes, and whether it is the one on. */
export interface SegLink {
  readonly text: string;
  readonly href: string;
  readonly on: boolean;
}

/** A breakdown's row, its numbers in words. */
export interface AnRow {
  readonly name: string;
  readonly machine?: string;
  readonly runs: number;
  readonly shipped: number;
  readonly median: string;
  readonly cameBack: number;
  readonly waited: string;
  readonly commits: number;
}

/** A breakdown: by agent, person, area, or workspace. */
export interface AnTable {
  readonly title: string;
  /** Agents name their machine, and count no commits. */
  readonly machine: boolean;
  readonly note?: string;
  readonly rows: readonly AnRow[];
  readonly all: number;
  /** Where every row reads, when some are left out. */
  readonly more?: string;
}

/** One of the week's numbers; a tile is a widget kind too (VAN-5059 point 10), named by its id. */
export interface AnTile {
  readonly id: TileId;
  readonly n: string;
  readonly what: string;
  readonly change?: { readonly text: string; readonly up: boolean };
}

/** A line of hours: by program or by person. */
export interface HoursRow {
  readonly name: string;
  readonly hours: number;
  readonly capacity: number;
  readonly used: string;
}

/** One set of words searched for, its numbers and its last day in words. */
export interface SearchedRow {
  readonly words: string;
  readonly pattern: boolean;
  readonly times: number;
  readonly days: number;
  readonly last: string;
}

/** What was searched for, or only what found nothing (VAN-3127). */
export interface SearchedTable {
  readonly rows: readonly SearchedRow[];
  readonly all: number;
  readonly more?: string;
  /** Why it is empty, when the lens can hold none. */
  readonly note?: string;
}

/** The whole tab, laid out: every number in its words, every link made. */
export interface AnalyticsModel {
  /** Whose week it counts, over what: "Beacon, everyone, 1 workspace you may open". */
  readonly scope: string;
  readonly week: string;
  readonly zooms: readonly SegLink[];
  readonly whose: readonly SegLink[];
  readonly earlier: string;
  readonly later: string;
  readonly tiles: readonly AnTile[];
  /** What a tile pinned from here names: this zoom, and whether it counts the reader's own. */
  readonly pin: { readonly zoom: string; readonly mine: boolean };
  /** What AI cost, building beside talking, when the reader may see it here. */
  readonly cost?: CostModel;
  /** Items shipped a day, stacked by the three workspaces that shipped most and the rest together. */
  readonly shipped: { readonly names: readonly string[]; readonly days: readonly { readonly label: string; readonly title: string; readonly parts: readonly { readonly series: number; readonly pct: number; readonly title: string }[] }[] };
  readonly sizes: readonly { readonly kind: string; readonly sizes: readonly { readonly size: string; readonly pct: number; readonly took: string; readonly title: string }[] }[];
  readonly tables: readonly AnTable[];
  readonly load: { readonly rows: readonly { readonly name: string; readonly open: number; readonly mirrored: number; readonly perWeek: number; readonly weeks: string; readonly over: boolean }[]; readonly all: number; readonly more?: string; readonly note?: string };
  readonly searches: SearchedTable;
  readonly misses: SearchedTable;
  readonly time?: { readonly use: string; readonly shipped: number; readonly programs: readonly HoursRow[]; readonly people: readonly HoursRow[]; readonly note?: string };
  /** The tables Orrery holds these numbers in. */
  readonly orrery: readonly string[];
}

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const took = (ms: number | null): string => (ms === null ? 'none' : tookText(ms));
const pct = (n: number, most: number): number => Math.round((n / most) * 1000) / 10;

/** The week's tiles, as Analytics draws them and a pinned tile reads them. */
export function tiles(a: AnalyticsAnswer): readonly AnTile[] {
  const t = a.totals;
  const diff = t.shipped - a.before.shipped;
  return [
    { id: 'runs', n: String(t.runs), what: 'runs' },
    { id: 'shipped', n: String(t.shipped), what: 'items shipped', ...(diff ? { change: { text: `${diff > 0 ? '+' : ''}${diff} on the week before`, up: diff > 0 } } : {}) },
    { id: 'ship-time', n: took(t.ship50), what: 'median from taking it to shipped' },
    { id: 'releases', n: String(t.releases), what: 'releases' },
    { id: 'came-back', n: String(t.cameBack), what: 'came back' },
    { id: 'wait', n: took(t.wait50), what: `median wait, ${t.asks + t.approvals} asks and approvals` },
    { id: 'commits', n: String(t.commits), what: 'commits on default branches' },
  ];
}

function shipped(a: AnalyticsAnswer): AnalyticsModel['shipped'] {
  const per = new Map<string, number>();
  for (const s of a.shippedByDay) per.set(s.workspace, (per.get(s.workspace) ?? 0) + s.n);
  const top = [...per].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([w]) => w);
  const series = (w: string): string => (top.includes(w) ? w : 'Other');
  const names = [...top, ...(per.size > top.length ? ['Other'] : [])];
  const days = a.days.map((day) => {
    const parts = new Map<string, number>();
    for (const s of a.shippedByDay.filter((x) => x.day === day)) parts.set(series(s.workspace), (parts.get(series(s.workspace)) ?? 0) + s.n);
    return { day, parts, n: [...parts.values()].reduce((x, y) => x + y, 0) };
  });
  const most = Math.max(1, ...days.map((d) => d.n));
  return {
    names,
    days: days.map((d) => ({
      label: new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
      title: `${dayText(d.day)}: ${d.n} shipped`,
      parts: names.flatMap((w, i) => (d.parts.get(w) ? [{ series: i + 1, pct: pct(d.parts.get(w)!, most), title: `${w}: ${d.parts.get(w)}` }] : [])),
    })),
  };
}

/** Each kind's sizes under its own name, in its own order: a size means what its kind says. */
function sizes(a: AnalyticsAnswer): AnalyticsModel['sizes'] {
  const most = Math.max(1, ...a.bySize.flatMap((k) => k.sizes.map((s) => s.p50 ?? 0)));
  return a.bySize.map((k) => ({ kind: k.name, sizes: k.sizes.map((s) => ({ size: s.size, pct: pct(s.p50 ?? 0, most), took: took(s.p50), title: `${s.n} shipped` })) }));
}

const anRow = (r: Row): AnRow => ({ name: r.name, ...(r.machine ? { machine: r.machine } : {}), runs: r.runs, shipped: r.shipped, median: took(r.ship50), cameBack: r.cameBack, waited: r.asks + r.approvals ? took(r.waited) : 'none', commits: r.commits });

const hoursRow = (x: { name: string; hours: number; capacity: number; utilization: number | null }): HoursRow => ({ name: x.name, hours: x.hours, capacity: x.capacity, used: x.utilization === null ? '' : `${Math.round(x.utilization * 100)}%` });

/** The whole tab, laid out for the app. */
export function analyticsModel(v: AnalyticsView, href: AnalyticsHref): AnalyticsModel {
  const a = v.answer;
  const l = a.lens;
  const at = (zoom: string, over: Partial<Pick<Lens, 'week' | 'mine'>> = {}): string => href(zoom, lensPart(l, { ...over, part: null }));
  const more = (b: Part): string | undefined => (l.part === b ? undefined : href(a.zoom.id, lensPart(l, { part: b })));
  const note = reachNote(a);
  const table = (title: string, rows: readonly Row[], part: Part, machine: boolean, withNote = false): AnTable => {
    const m = more(part);
    return { title, machine, ...(withNote && note ? { note } : {}), rows: rows.map(anRow), all: a.sizes[part], ...(m ? { more: m } : {}) };
  };
  const searched = (c: Counted): SearchedTable => {
    const m = more(c);
    return { rows: a[c].map((r) => ({ words: r.words, pattern: r.pattern, times: r[c], days: r.days, last: dayText(r.last) })), all: a.sizes[c], ...(m ? { more: m } : {}), ...(l.mine ? { note: NO_ASKER } : {}) };
  };
  const loadMore = more('load');
  const timeNote = v.time ? reachNote(v.time) : undefined;
  return {
    scope: `${a.zoom.name}, ${l.mine ? 'your own runs and agents' : 'everyone'}, ${a.zoom.workspaces.length} space${a.zoom.workspaces.length === 1 ? '' : 's'} you may open`,
    week: dayText(l.week),
    zooms: [...(v.home ? [{ text: v.home.name, href: at(v.home.id), on: a.zoom.id === v.home.id }] : []), { text: 'My spaces', href: at('~'), on: a.zoom.id === '~' }, ...(v.estate ? [{ text: 'Estate', href: at('estate'), on: a.zoom.id === 'estate' }] : [])],
    whose: [
      { text: 'Everyone', href: at(a.zoom.id, { mine: false }), on: !l.mine },
      { text: 'Mine', href: at(a.zoom.id, { mine: true }), on: l.mine },
    ],
    earlier: at(a.zoom.id, { week: addDays(l.week, -7) }),
    later: at(a.zoom.id, { week: addDays(l.week, 7) }),
    tiles: tiles(a),
    pin: { zoom: a.zoom.id, mine: l.mine },
    ...(a.cost ? { cost: costModel(a.cost, { one: a.zoom.kind === 'workspace', mine: l.mine }) } : {}),
    shipped: shipped(a),
    sizes: sizes(a),
    tables: [table('Agent', a.agents, 'agents', true), table('Person', a.people, 'people', false, true), table('Area', a.scopes, 'scopes', false), table('Workspace', a.workspaces, 'workspaces', false)],
    load: { rows: a.load.map((x) => ({ name: x.name, open: x.open, mirrored: x.mirrored, perWeek: Math.round(x.perWeek * 10) / 10, weeks: weeksText(x), over: x.over })), all: a.sizes.load, ...(loadMore ? { more: loadMore } : {}), ...(note ? { note } : {}) },
    searches: searched('searches'),
    misses: searched('misses'),
    ...(v.time ? { time: { use: useText(v.time.totals), shipped: v.time.shipped, programs: v.time.programs.map(hoursRow), people: v.time.people.map(hoursRow), ...(timeNote ? { note: timeNote } : {}) } } : {}),
    orrery: TABLES.map((x) => x.id),
  };
}
