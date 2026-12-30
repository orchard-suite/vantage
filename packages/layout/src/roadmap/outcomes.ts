/**
 * A roadmap as its initiatives (VAN-3125): each item with parts on the scale
 * is a lane, its parts are bars on one calendar, and one initiative reads as
 * a line of stops. The export's layout and the page's surface both place
 * from here, so the picture is the same wherever it draws.
 */
import { RULES } from '../style.ts';
import { textWidth } from '../text/measure.ts';
import { dayNumber, fit, isOpen, shortDay } from './common.ts';
import type { RoadmapData, RoadmapItem, SpanKind, TeamLoad } from './types.ts';

const O = RULES.roadmap.outcomes;
const T = RULES.roadmap.text;

/** Where an item sits on the calendar, in day numbers; ends are exclusive. */
export interface Span {
  readonly start: number;
  /** Solid up to here: the day it finished, or today while it is under way. */
  readonly solidTo?: number;
  readonly end: number;
  /** Its landing window, from the 50% to the 85% forecast. */
  readonly window?: { readonly from: number; readonly to: number };
  readonly kind: SpanKind;
}

/** An item's name on a bar or a stop: its short name, or its title cut to fit, which says it was cut. */
export function nameOf(i: Pick<RoadmapItem, 'title' | 'short'>): { readonly text: string; readonly cut: boolean } {
  if (i.short) return { text: i.short, cut: false };
  const text = fit(i.title, T.small, 'medium', O.nameMax);
  return { text, cut: text !== i.title };
}

/** Open work with no day at all: not begun, no forecast, and no plan. It waits in the tray for a date (VAN-3053). */
export const isUndated = (i: RoadmapItem): boolean => isOpen(i) && !i.began && !i.ended && !i.forecast && !i.planned?.start && !i.planned?.end;

/** Where an item sits between the day it began and the day it likely lands; none for an item with no day at all. */
export function spanOf(i: RoadmapItem, today: number): Span | undefined {
  if (i.ended) {
    const end = dayNumber(i.ended) + 1;
    return { start: Math.min(i.began ? dayNumber(i.began) : end - 1, end - 1), solidTo: end, end, kind: 'done' };
  }
  if (!isOpen(i)) return undefined;
  if (isUndated(i)) return undefined;
  // Work with no forecast and no start stands where its plan puts it.
  if (!i.forecast && !i.began && i.planned) {
    const from = dayNumber((i.planned.start ?? i.planned.end)!);
    return { start: from, end: Math.max(dayNumber((i.planned.end ?? i.planned.start)!) + 1, from + 1), kind: 'planned' };
  }
  const p50 = i.forecast ? dayNumber(i.forecast.p50) + 1 : undefined;
  const p85 = i.forecast ? dayNumber(i.forecast.p85) + 1 : undefined;
  const began = i.began ? dayNumber(i.began) : undefined;
  const start = began ?? Math.max(today, i.forecast?.start ? Math.min(dayNumber(i.forecast.start), (p50 ?? today + 1) - 1) : (p50 ?? today + 1) - O.leadDays);
  const end = Math.max(p85 ?? today + 1, start + 1);
  return {
    start,
    ...(began !== undefined ? { solidTo: Math.max(start, today) } : {}),
    end,
    ...(p50 !== undefined && p85 !== undefined && p85 > today ? { window: { from: Math.max(start, Math.min(p50, p85 - 1)), to: p85 } } : {}),
    kind: began !== undefined ? 'building' : 'planned',
  };
}

export interface OutcomeBar {
  readonly item: RoadmapItem;
  readonly name: { readonly text: string; readonly cut: boolean };
  readonly span: Span;
  /** It waits on open work. */
  readonly blocked: boolean;
  /** The bars it waits on: what it waits on itself, or in lanes by a field what stands for a parent not drawn. */
  readonly waits: readonly string[];
  /** It is an initiative with a lane of its own. */
  readonly opens: boolean;
  /** The row of its lane it sits on, from 0. */
  readonly track: number;
}

export interface OutcomeLane {
  /** The initiative; none for the lane of work under no initiative, or of a place. */
  readonly item?: RoadmapItem;
  /** The place a map's lane stands for, which opens to its initiatives. */
  readonly place?: string;
  /** A place's open items of any kind, drawn or not. */
  readonly work?: number;
  /** In lanes by team, the team's load over time against its hours. */
  readonly load?: TeamLoad;
  readonly name: string;
  readonly depth: number;
  readonly done: number;
  readonly total: number;
  /** The day it likely lands, or the day it finished. */
  readonly lands?: string;
  readonly landed: boolean;
  /** Its color, one of the palette's hues, the same on every draw. */
  readonly hue: number;
  readonly bars: readonly OutcomeBar[];
  readonly tracks: number;
  /** Parts finished before the scale begins, on the list. */
  readonly earlier: number;
  /** The initiative's own plan, in day numbers, shaded behind its parts (VAN-3053). */
  readonly plan?: { readonly from: number; readonly to: number };
  /** The initiative's forecast band, its 50% to its 85% day. */
  readonly band?: { readonly from: number; readonly to: number };
}

/** Whether a finished item still shows: it finished inside the scale. */
const shows = (i: RoadmapItem, start: number, today: number): boolean => {
  const s = spanOf(i, today);
  return s !== undefined && (s.kind !== 'done' || s.end > start);
};

/**
 * The lanes, initiative by initiative: each item whose parts show is a lane, in
 * the kind's order with an initiative's own initiatives after it. Bars pack into
 * rows, each bar's name kept clear of the next, at `perDay` pixels a day.
 * Work under no initiative is one lane; with no initiative at all, a lane per
 * horizon. In lanes by a field, a lane per value of it.
 */
export function outcomeLanes(data: RoadmapData, start: number, perDay: number): OutcomeLane[] {
  const today = dayNumber(data.today);
  const drawn = new Set(data.items.map((i) => i.key));
  const kids = new Map<string, RoadmapItem[]>();
  for (const i of data.items) if (i.parent && drawn.has(i.parent)) kids.set(i.parent, [...(kids.get(i.parent) ?? []), i]);
  const isLane = (i: RoadmapItem): boolean => (kids.get(i.key) ?? []).some((k) => shows(k, start, today));
  if (data.byPlace) return data.lanes.map((l) => placeLane(l, data.items.filter((i) => i.lane === l.id && (!i.parent || !drawn.has(i.parent))), start, today, perDay, isLane));
  if (data.lanesBy) return fieldLanes(data, kids, start, today, perDay);
  const lanes: OutcomeLane[] = [];
  const walk = (i: RoadmapItem, depth: number): void => {
    if (!isLane(i)) return;
    const parts = kids.get(i.key) ?? [];
    const bars = pack(parts.filter((k) => shows(k, start, today)), today, perDay, isLane);
    const lands = i.ended ?? i.forecast?.p85;
    lanes.push({ item: i, name: nameOf(i).text, depth, done: i.parts.done, total: i.parts.total, ...(lands ? { lands } : {}), landed: i.ended !== undefined, hue: hueOf(i.key), bars, tracks: tracksOf(bars), earlier: parts.filter((k) => k.class === 'done' && !shows(k, start, today)).length, ...windowsOf(i) });
    for (const k of parts) walk(k, depth + 1);
  };
  const roots = data.items.filter((i) => !i.parent || !drawn.has(i.parent));
  for (const r of roots) walk(r, 0);
  const loose = roots.filter((r) => !isLane(r) && shows(r, start, today));
  // Beside initiatives, loose work is one lane. A roadmap with no initiative at all is laid out by when instead: a lane per horizon.
  const groups = lanes.length || !data.byHorizon ? [{ name: 'Not under an outcome', hue: -1, items: loose }] : [...data.lanes.map((l) => ({ name: l.text, hue: hueOf(l.id), items: loose.filter((i) => i.lane === l.id) })), { name: 'No horizon', hue: -1, items: loose.filter((i) => !data.lanes.some((l) => l.id === i.lane)) }];
  for (const g of groups) {
    if (!g.items.length) continue;
    const bars = pack(g.items, today, perDay, () => false);
    const lands = g.items.filter(isOpen).map((i) => i.forecast?.p85).filter((d): d is string => d !== undefined).sort().at(-1);
    lanes.push({ name: g.name, depth: 0, done: g.items.filter((i) => i.class === 'done').length, total: g.items.length, ...(lands ? { lands } : {}), landed: false, hue: g.hue, bars, tracks: tracksOf(bars), earlier: 0 });
  }
  return lanes;
}

/** A map's place as a lane: its top items as bars, each initiative among them opening to its parts. */
function placeLane(l: RoadmapData['lanes'][number], items: readonly RoadmapItem[], start: number, today: number, perDay: number, opens: (i: RoadmapItem) => boolean): OutcomeLane {
  const bars = pack(items.filter((i) => shows(i, start, today)), today, perDay, opens);
  const lands = items.filter(isOpen).map((i) => i.forecast?.p85).filter((d): d is string => d !== undefined).sort().at(-1);
  return { place: l.id, ...(l.work !== undefined ? { work: l.work } : {}), name: l.text, depth: 0, done: items.filter((i) => i.class === 'done').length, total: items.length, ...(lands ? { lands } : {}), landed: false, hue: hueOf(l.id), bars, tracks: tracksOf(bars), earlier: items.filter((i) => i.class === 'done' && !shows(i, start, today)).length };
}

/** A lane per value of a field (VAN-3050): the work itself as bars, so a parent whose parts are drawn is left to them, each in its own lane. */
function fieldLanes(data: RoadmapData, kids: ReadonlyMap<string, readonly RoadmapItem[]>, start: number, today: number, perDay: number): OutcomeLane[] {
  const loads = new Map((data.load ?? []).map((l) => [l.scope, l]));
  const work = data.items.filter((i) => !kids.has(i.key));
  const waits = liftedWaits(data, kids);
  const hues = apart(data.lanes.map((l) => l.id));
  return data.lanes.flatMap((l) => {
    const items = work.filter((i) => i.lane === l.id);
    const load = loads.get(l.id);
    // A lane with nothing on the scale and nothing open says nothing.
    if (!items.some((i) => isOpen(i) || shows(i, start, today)) && !load?.weeks.length) return [];
    const { place: _, ...lane } = placeLane(l, items, start, today, perDay, () => false);
    return [{ ...lane, hue: hues.get(l.id)!, bars: lane.bars.map((b) => ({ ...b, waits: waits(b.item) })), ...(load ? { load } : {}) }];
  });
}

/**
 * What each bar waits on when parents are not bars themselves: a wait on a
 * parent is a wait on its part that lands last, and a parent's own wait
 * holds its part that starts first.
 */
function liftedWaits(data: RoadmapData, kids: ReadonlyMap<string, readonly RoadmapItem[]>): (i: RoadmapItem) => readonly string[] {
  const byKey = new Map(data.items.map((i) => [i.key, i]));
  const openWork = (key: string, seen = new Set<string>()): RoadmapItem[] => {
    if (seen.has(key)) return [];
    seen.add(key);
    const parts = kids.get(key);
    return parts ? parts.flatMap((k) => openWork(k.key, seen)) : [byKey.get(key)!].filter((i) => i && isOpen(i));
  };
  const first = (xs: readonly RoadmapItem[], by: (i: RoadmapItem) => string): RoadmapItem | undefined => [...xs].sort((a, b) => by(a).localeCompare(by(b)) || a.key.localeCompare(b.key))[0];
  const last = (key: string): string | undefined => {
    const open = openWork(key);
    return open.length ? [...open].sort((a, b) => (b.forecast?.p85 ?? '').localeCompare(a.forecast?.p85 ?? '') || a.key.localeCompare(b.key))[0]!.key : undefined;
  };
  const held = new Map<string, string[]>();
  for (const [parent] of kids) {
    const waits = byKey.get(parent)?.waitsOn ?? [];
    if (!waits.length) continue;
    const starts = first(openWork(parent).filter((i) => !i.began), (i) => i.forecast?.start ?? i.forecast?.p50 ?? '9999');
    if (starts) held.set(starts.key, [...(held.get(starts.key) ?? []), ...waits]);
  }
  return (i) => [...new Set([...i.waitsOn, ...(held.get(i.key) ?? [])].map((k) => (kids.has(k) ? last(k) : k)).filter((k): k is string => k !== undefined && k !== i.key))];
}

/** Words for when an initiative lands: the day it did, or its 85% day. */
export const landsWords = (l: { readonly lands?: string; readonly landed: boolean }): string => (l.lands ? `${l.landed ? 'landed' : 'lands'} ${shortDay(l.lands)}` : 'no forecast yet');

/** A lane's facts in one line: for a place, its open work; then its parts done and when it lands. */
export const laneFacts = (l: OutcomeLane): string => `${l.place !== undefined ? `${l.work ?? 0} open · ` : ''}${l.done} of ${l.total} done · ${landsWords(l)}`;

/** An initiative's own plan and, while it is open, its forecast band, in day numbers with exclusive ends. */
function windowsOf(i: RoadmapItem): Pick<OutcomeLane, 'plan' | 'band'> {
  const p = i.planned;
  const from = p?.start ?? p?.end;
  const plan = from ? { from: dayNumber(from), to: dayNumber((p?.end ?? from)!) + 1 } : undefined;
  const band = i.forecast && isOpen(i) ? { from: dayNumber(i.forecast.p50), to: dayNumber(i.forecast.p85) + 1 } : undefined;
  return { ...(plan ? { plan } : {}), ...(band ? { band } : {}) };
}

const tracksOf = (bars: readonly OutcomeBar[]): number => bars.reduce((n, b) => Math.max(n, b.track + 1), 0);

/** The color families initiatives cycle through, by name; a theme gives each its colors. Work under no initiative is slate. */
export const OUTCOME_HUES = ['blue', 'violet', 'emerald', 'amber', 'teal', 'pink'] as const;
export const hueName = (hue: number): (typeof OUTCOME_HUES)[number] | 'slate' => (hue < 0 ? 'slate' : OUTCOME_HUES[hue % OUTCOME_HUES.length]!);

/** A stable hue for an initiative, so its color stays put as items move. */
export function hueOf(key: string): number {
  let n = 0;
  for (const c of key) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n % OUTCOME_HUES.length;
}

/** A hue for each lane that stands beside the others: its own, or the next one no lane above it took. */
function apart(ids: readonly string[]): ReadonlyMap<string, number> {
  const taken: number[] = [];
  for (const id of ids) {
    const round = taken.slice(taken.length - (taken.length % OUTCOME_HUES.length));
    let hue = hueOf(id);
    while (round.includes(hue)) hue = (hue + 1) % OUTCOME_HUES.length;
    taken.push(hue);
  }
  return new Map(ids.map((id, i) => [id, taken[i]!]));
}

/**
 * Bars in start order, each on the first row where it fits after what is
 * there. An open bar keeps room for its whole name after it; a finished one
 * keeps only its own width, its name cut to fit inside it, or left off when
 * the bar is too short to hold one, so done work stays dense.
 */
function pack(items: readonly RoadmapItem[], today: number, perDay: number, opens: (i: RoadmapItem) => boolean): OutcomeBar[] {
  const rows: number[] = [];
  const out: OutcomeBar[] = [];
  const placed = items.map((item) => ({ item, span: spanOf(item, today)! })).sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
  for (const { item, span } of placed) {
    const full = nameOf(item);
    const blocked = isOpen(item) && item.waitsOn.length > 0;
    const inside = (span.end - span.start) * perDay - 2 * O.labelPad;
    const name = span.kind !== 'done' ? full : inside < O.nameMin ? { text: '', cut: true } : { text: fit(full.text, T.small, 'medium', inside), cut: true };
    const room = span.kind === 'done' ? 0 : (textWidth(name.text, T.small, 'medium') + 2 * O.labelPad + (blocked ? O.blockRoom : 0)) / perDay;
    const until = Math.max(span.end, span.start + room) + O.gap / perDay;
    let track = rows.findIndex((r) => r <= span.start);
    if (track < 0) track = rows.push(until) - 1;
    else rows[track] = until;
    out.push({ item, name, span, blocked, waits: item.waitsOn, opens: opens(item), track });
  }
  return out;
}

export interface PathStop {
  readonly item: RoadmapItem;
  readonly name: { readonly text: string; readonly cut: boolean };
  readonly kind: SpanKind;
  readonly blocked: boolean;
}

export interface OutcomePath {
  readonly item?: RoadmapItem;
  readonly name: string;
  readonly hue: number;
  /** Its parts in the order they land: finished first, by the day they did, then open, by their forecast. */
  readonly stops: readonly PathStop[];
  /** The first stop not yet finished; the length when every stop is. */
  readonly here: number;
  readonly lands?: string;
  readonly landed: boolean;
}

/** One initiative as a line of stops: the one named, else the milestone's, else the first initiative with parts. */
export function outcomePath(data: RoadmapData, key?: string): OutcomePath | undefined {
  const drawn = new Set(data.items.map((i) => i.key));
  const hasKids = (k: string): boolean => data.items.some((i) => i.parent === k);
  const pick = (key ? data.items.find((i) => i.key === key) : undefined) ?? data.items.find((i) => i.key === data.milestone?.key) ?? data.items.find((i) => (!i.parent || !drawn.has(i.parent)) && hasKids(i.key));
  if (!pick) return undefined;
  const parts = data.items.filter((i) => i.parent === pick.key && i.class !== 'parked');
  const rank = (i: RoadmapItem): string => (i.ended ? `0${i.ended}` : `1${i.forecast?.p85 ?? '9999'}`);
  const stops = [...parts].sort((a, b) => rank(a).localeCompare(rank(b)) || a.key.localeCompare(b.key)).map((item) => ({ item, name: nameOf(item), kind: (item.ended || item.class === 'done' ? 'done' : item.class === 'in-progress' ? 'building' : 'planned') as SpanKind, blocked: isOpen(item) && item.waitsOn.length > 0 }));
  const here = stops.findIndex((s) => s.kind !== 'done');
  const lands = pick.ended ?? pick.forecast?.p85;
  return { item: pick, name: nameOf(pick).text, hue: hueOf(pick.key), stops, here: here < 0 ? stops.length : here, ...(lands ? { lands } : {}), landed: pick.ended !== undefined };
}
