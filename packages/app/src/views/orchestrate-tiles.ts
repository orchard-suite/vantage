/**
 * The map of Orchestrate (VAN-3180), pure: the open work in view as tiles,
 * an epic each in its program's box, one place's epics in the order they
 * start in, or one item each inside an epic; what
 * color a tile takes by the thing the reader colors by; and what its card
 * counts. A tile's count is the rows its card and its list show.
 */
import { squarify } from '../../../hub/src/web/treemap.ts';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { Lens, WorkRow, WorkSum } from '../../../hub/src/web/orchestrate-work-model.ts';
import { onMap, plus, sumUp, tilesIn } from '../../../hub/src/web/orchestrate-rest.ts';
import { count, dayText, resting, stateWord, type InView, type Names } from './orchestrate-model.ts';
import { looseId } from './orchestrate-picks.ts';
import { bandsOf, epicsIn, namedStarts, type EpicAt } from './orchestrate-starts.ts';
import { behindOf } from './waits.ts';

export type Tone = 'build' | 'rest' | 'calm' | 'watch' | 'bad' | 'none';

/** An epic's open work, a place's work in no epic, or one item. */
export interface Tile {
  readonly key: string;
  readonly title: string;
  /** A screen reader's words for it, and the small line under its name. */
  readonly sub: string;
  readonly tone: Tone;
  /** Its open work counted, and its rows: none yet where the page opened on counts. */
  readonly sum: WorkSum;
  readonly rows: readonly WorkRow[];
  /** The place it falls in, by id. */
  readonly lane?: string;
  readonly value: number;
  readonly item?: WorkRow;
  /** Its epic's own page. */
  readonly href?: string;
  /** What waits behind it, under its small line. */
  readonly behind?: string;
  /** Start here names it in its own place (orchestrate-start.tsx): filled where State has no color for it, else an edge round the color it has. */
  readonly first?: 'full' | 'edge';
}
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
export interface Region {
  readonly id: string;
  readonly name: string;
  readonly open: number;
  readonly box: Box;
  readonly tiles: readonly { readonly tile: Tile; readonly box: Box }[];
}

const DAY = 86_400_000;
export const daysSince = (day: string | undefined, today: string): number | undefined => (day ? Math.max(0, Math.round((Date.parse(today) - Date.parse(day)) / DAY)) : undefined);

/** How a tile stands on what the reader colors by, and the words for it: an epic's, a place's loose work, or one item's own. */
function face(lens: Lens, sum: WorkSum, n: Names, p: OrchestratePage, today: string, of: { readonly epic?: string; readonly item?: WorkRow }): { readonly tone: Tone; readonly says: string } {
  const e = of.epic === undefined ? undefined : p.work?.epics.find((x) => x.key === of.epic);
  if (lens === 'state') return { tone: sum.building ? 'build' : sum.stopped ? 'rest' : 'none', says: of.item ? '' : sum.building ? `${sum.building} building` : sum.stopped ? `${sum.stopped} stopped` : '' };
  if (lens === 'sitting') {
    // An epic sits since work in it last shipped; an item, since it last changed.
    const days = of.item ? daysSince(of.item.moved, today) : e?.age;
    return { tone: days === undefined ? 'none' : days < 3 ? 'calm' : days <= 14 ? 'watch' : 'bad', says: days === undefined ? (e ? 'none shipped yet' : '') : days === 0 ? 'today' : count(days, 'day') };
  }
  if (lens === 'blocked') return { tone: !sum.waiting ? 'calm' : sum.waiting * 3 < sum.open ? 'watch' : 'bad', says: of.item ? (sum.waiting ? 'waits' : '') : sum.waiting ? `${sum.waiting} of ${sum.open} wait` : 'none wait' };
  if (lens === 'friction') {
    const snags = e?.snags || sum.snags;
    return { tone: snags < 2 ? 'calm' : snags < 5 ? 'watch' : 'bad', says: snags ? count(snags, 'snag') : 'no snags' };
  }
  const plans = Object.keys(sum.plans).filter((k) => n.plan[k]);
  const by = plans.flatMap((k) => p.work?.plans[k]?.by ?? []).sort().pop();
  const all = plans.reduce((t, k) => t + sum.plans[k]!, 0) === sum.open;
  const late = by !== undefined && by < today;
  return { tone: !plans.length ? 'none' : late ? 'bad' : all ? 'calm' : 'watch', says: !plans.length ? 'in no plan' : by ? `${all ? '' : 'some '}by ${dayText(by, today)}` : all ? 'in a plan' : 'some in a plan' };
}

/** The mark and the words of an epic Start here names: one that somebody started is picked up again. */
const START = 'Start here';
const AGAIN = 'Pick up again';
const starts = (lens: Lens, tone: Tone): string => (lens === 'state' && tone === 'rest' ? AGAIN : START);
const marked = (first: boolean, lens: Lens, tone: Tone, sub: string): Pick<Tile, 'sub' | 'first'> => (first ? { sub: `${starts(lens, tone)}: ${sub}`, first: lens === 'state' && tone === 'none' ? 'full' : 'edge' } : { sub });

/** What each color says, in the order the map's key lists them: of an epic, and of one item where its words differ. */
const SAYS: Readonly<Record<Lens, readonly (readonly [Tone, string, item?: string])[]>> = {
  state: [['none', 'Not started'], ['build', 'Being built'], ['rest', 'Stopped']],
  sitting: [['calm', 'Under 3 days'], ['watch', '3 to 14 days'], ['bad', 'Over 14 days'], ['none', 'None shipped yet', 'No date']],
  blocked: [['calm', 'None waits', 'Free'], ['watch', 'Some waits'], ['bad', 'A third or more', 'Waits']],
  friction: [['calm', '0 or 1 snag'], ['watch', '2 to 4 snags'], ['bad', '5 or more']],
  done: [['calm', 'All in a plan', 'In a plan'], ['watch', 'Some in a plan'], ['bad', 'Late'], ['none', 'In no plan']],
};

/** One line of the map's key: a color as a tile wears it, and what it says. */
export interface KeyLine {
  readonly tone: Tone;
  readonly first?: Tile['first'];
  readonly says: string;
}

/** The key to the colors the map shows now, and no others. */
export function keyOf(lens: Lens, tiles: readonly Tile[]): readonly KeyLine[] {
  const plain = SAYS[lens].flatMap(([tone, epic, item]): KeyLine[] => {
    const t = tiles.find((x) => x.tone === tone && x.first !== 'full');
    return t ? [{ tone, says: t.item ? (item ?? epic) : epic }] : [];
  });
  const named = tiles.filter((t) => t.first);
  const mark = (says: string): readonly KeyLine[] => {
    const of = named.filter((t) => starts(lens, t.tone) === says);
    const t = of.find((x) => x.first === 'full') ?? of[0];
    return t ? [{ tone: lens === 'state' ? t.tone : 'calm', first: t.first, says }] : [];
  };
  return [...plain, ...mark(START), ...mark(AGAIN)];
}

/** The map's work by epic and place: counted from the rows, or as the page counted it where it holds only the first of them. */
export const sumsOf = (p: OrchestratePage, v: InView): readonly { readonly epic?: string; readonly lane?: string; readonly sum: WorkSum; readonly rows?: readonly WorkRow[] }[] => (p.work?.rest ? (v.settled ? p.work.rest.tiles : []) : tilesIn(v.rows));

interface Held {
  readonly sum: WorkSum;
  readonly rows: readonly WorkRow[];
}

/** The open work in view by place, then by epic: '' for a place's work in none. */
function heldIn(p: OrchestratePage, v: InView): ReadonlyMap<string, ReadonlyMap<string, Held>> {
  const lanes = new Map<string, Map<string, Held>>();
  // An epic is one tile, in its own program's box, whatever programs its work is in; a map of one program holds that program's work alone.
  const home = new Map((p.work?.epics ?? []).map((e) => [e.key, e]));
  for (const { epic, lane: own, sum, rows = [] } of sumsOf(p, v)) {
    const k = epic && home.has(epic) ? epic : '';
    const lane = p.program ?? home.get(k)?.lane ?? own;
    if (!lane) continue;
    const at = lanes.get(lane) ?? lanes.set(lane, new Map()).get(lane)!;
    const held = at.get(k);
    at.set(k, held ? { sum: plus(held.sum, sum), rows: [...held.rows, ...rows] } : { sum, rows });
  }
  return lanes;
}

/** What waits behind an epic, where any does. */
const behindIt = (e: EpicAt | undefined): { behind?: string } => (e?.behind ? { behind: `${e.behind} ${e.behind === 1 ? 'waits' : 'wait'} behind it` } : {});

/** The programs' boxes, each with its epics. */
export function programsOf(p: OrchestratePage, v: InView, n: Names, W: number, H: number, today: string): readonly Region[] {
  const home = new Map((p.work?.epics ?? []).map((e) => [e.key, e]));
  const order = new Map(epicsIn(p, undefined).map((e) => [e.epic, e]));
  const boxes = [...heldIn(p, v)].map(([id, epics]) => ({ id, epics, open: [...epics.values()].reduce((t, h) => t + h.sum.open, 0) })).sort((a, b) => byName(a.id, b.id));
  return squarify(boxes, (b) => b.open + 4, W, H).map(({ item: b, ...at }) => {
    const box = scaled(at, W, H);
    const inner = { x: box.x + 7, y: box.y + 29, w: Math.max(0, box.w - 14), h: Math.max(0, box.h - 36) };
    const named = new Set(namedStarts(p, b.id).map((e) => e.epic));
    const tiles = [...b.epics].map(([k, h]): Tile => {
      const f = face(p.lens, h.sum, n, p, today, k ? { epic: k } : {});
      return { key: k || looseId(b.id), title: k ? n.epic.get(k)! : 'In no epic', ...h, lane: b.id, value: h.sum.open, tone: f.tone, ...marked(named.has(k), p.lens, f.tone, `${h.sum.open} open${f.says ? `, ${f.says}` : ''}`), ...(k ? { href: home.get(k)!.href } : {}), ...behindIt(order.get(k)) };
    });
    return { id: b.id, name: n.lane.get(b.id) ?? b.id, open: b.open, box, tiles: laid(tiles, inner) };
  });
}

/** One band of the map: what opens together, under its head. */
export interface Band {
  readonly name: string;
  readonly says: string;
  readonly box: Box;
}
export interface Bands {
  readonly heads: readonly Band[];
  readonly tiles: readonly { readonly tile: Tile; readonly box: Box }[];
  /** How tall they are drawn. */
  readonly h: number;
}

/** The space over a band for its name, and between two. */
const HEAD = 30;
const GAP = 12;
/** The height one part takes on a tile: as tall as fits, between these. */
const [PART_MOST, PART_LEAST, PART_PHONE] = [38, 20, 23];
const TILE_LEAST = 34;
/** The narrowest a column of tiles is drawn beside others. */
const COLUMN = 230;

/** One place's epics in the order they start in, left to right, or top to bottom on a phone. A tile keeps its size: the work it holds. */
export function bandsIn(p: OrchestratePage, v: InView, n: Names, lane: string, W: number, H: number, today: string, phone: boolean): Bands {
  const held = new Map(heldIn(p, v).get(lane) ?? []);
  const named = new Set(namedStarts(p, lane).map((e) => e.epic));
  const home = new Map((p.work?.epics ?? []).map((e) => [e.key, e]));
  const tileOf = (k: string, h: Held, at?: EpicAt): Tile => {
    const f = face(p.lens, h.sum, n, p, today, k ? { epic: k } : {});
    const first = named.has(k);
    const more = p.lens !== 'state' || f.says ? f.says : first || !at ? '' : at.free ? `${at.free} free now` : at.behind ? `${at.behind} behind it` : at.step === 1 && at.left ? 'none free yet' : '';
    const back = p.lens !== 'state' || f.says || first ? behindIt(at) : {};
    return { key: k || looseId(lane), title: k ? n.epic.get(k)! : 'In no epic', ...h, lane, value: h.sum.open, tone: f.tone, ...marked(first, p.lens, f.tone, [count(h.sum.open, 'part'), more].filter(Boolean).join(', ')), ...(k ? { href: home.get(k)!.href } : {}), ...back };
  };
  const bands = bandsOf(epicsIn(p, lane).filter((e) => held.has(e.epic))).map((b) => ({
    ...b,
    tiles: b.epics.map((e) => {
      const h = held.get(e.epic)!;
      held.delete(e.epic);
      return tileOf(e.epic, h, e);
    }),
  }));
  // Work the order does not hold, such as work in no epic, stands with what may start, or last when all of it waits.
  for (const [k, h] of [...held].sort((a, b) => byName(a[0], b[0]))) {
    if (!bands.length) bands.push({ name: 'Open now', says: '', epics: [], tiles: [] });
    (h.sum.waiting === h.sum.open ? bands.at(-1)! : bands[0]!).tiles.push(tileOf(k, h));
  }
  if (!W || !bands.length) return { heads: [], tiles: [], h: H };
  const tall = (t: Tile, u: number): number => Math.max(TILE_LEAST, t.value * u);
  /** The tiles of one band over so many columns, each on the shortest, in their order. */
  const stack = (tiles: readonly Tile[], columns: number, u: number): { readonly at: readonly { readonly tile: Tile; readonly column: number; readonly y: number }[]; readonly h: number } => {
    const ends = Array.from({ length: columns }, () => 0);
    const at = tiles.map((tile) => {
      const column = ends.indexOf(Math.min(...ends));
      const y = ends[column]!;
      ends[column] = y + tall(tile, u);
      return { tile, column, y };
    });
    return { at, h: Math.max(0, ...ends) };
  };
  if (phone) {
    let y = 0;
    const heads: Band[] = [];
    const tiles: { tile: Tile; box: Box }[] = [];
    for (const b of bands) {
      const s = stack(b.tiles, 1, PART_PHONE);
      heads.push({ name: b.name, says: b.says, box: { x: 0, y, w: W, h: HEAD } });
      for (const t of s.at) tiles.push({ tile: t.tile, box: { x: 0, y: y + HEAD + t.y, w: W, h: tall(t.tile, PART_PHONE) } });
      y += HEAD + s.h + GAP;
    }
    return { heads, tiles, h: y };
  }
  const columns = bands.map(() => 1);
  const total = (): number => columns.reduce((a, b) => a + b, 0);
  const room = H - HEAD;
  const heights = (u: number): readonly number[] => bands.map((b, i) => stack(b.tiles, columns[i]!, u).h);
  let u = PART_MOST;
  for (;;) {
    u = PART_MOST;
    while (u > PART_LEAST && Math.max(...heights(u)) > room) u--;
    const now = heights(u);
    const most = Math.max(...now);
    const i = now.indexOf(most);
    if (most <= room || (total() + 1) * COLUMN > W || columns[i]! >= bands[i]!.tiles.length) break;
    columns[i]!++;
  }
  const each = (W - GAP * (bands.length - 1)) / total();
  let x = 0;
  const heads: Band[] = [];
  const tiles: { tile: Tile; box: Box }[] = [];
  bands.forEach((b, i) => {
    const w = each * columns[i]!;
    heads.push({ name: b.name, says: b.says, box: { x, y: 0, w, h: HEAD } });
    for (const t of stack(b.tiles, columns[i]!, u).at) tiles.push({ tile: t.tile, box: { x: x + t.column * each, y: HEAD + t.y, w: each, h: tall(t.tile, u) } });
    x += w + GAP;
  });
  return { heads, tiles, h: Math.max(H, HEAD + Math.max(...heights(u))) };
}

const SIZE: Readonly<Record<string, number>> = { s: 1, m: 1.7, l: 3, xl: 4 };

/** The rows inside an epic, or a place's work in no epic, one tile each. */
export function itemsOf(p: OrchestratePage, v: InView, n: Names, W: number, H: number, today: string): readonly { readonly tile: Tile; readonly box: Box }[] {
  const rows = onMap(v.rows).filter((r) => (p.in!.startsWith('loose:') ? looseId(r.lane ?? '') === p.in && !(r.epic && n.epic.has(r.epic)) : r.epic === p.in));
  const behind = behindOf(p.work);
  const tiles = rows.map((r): Tile => {
    const sum = sumUp([r]);
    const back = behind(r.key);
    const f = face(p.lens, sum, n, p, today, { item: r });
    const plan = r.plan && n.plan[r.plan]?.title;
    return { key: r.key, title: r.title, sum, rows: [r], ...(r.lane ? { lane: r.lane } : {}), value: SIZE[r.size?.toLowerCase() ?? ''] ?? 1, item: r, tone: f.tone, sub: [r.key, ...(f.says ? [f.says] : []), ...(plan && p.lens === 'state' ? [`in ${plan}`] : [])].join(' · '), ...(back ? { behind: `${back} ${back === 1 ? 'waits' : 'wait'} behind it` } : {}) };
  });
  return laid(tiles, { x: 0, y: 0, w: W, h: H });
}

/** Tiles of one size keep their places however the rows came. */
const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });
const scaled = (t: Box, w: number, h: number, x = 0, y = 0): Box => ({ x: x + (t.x / 100) * w, y: y + (t.y / 100) * h, w: (t.w / 100) * w, h: (t.h / 100) * h });
const laid = (tiles: readonly Tile[], b: Box): readonly { readonly tile: Tile; readonly box: Box }[] => (b.w && b.h ? squarify([...tiles].sort((a, b) => byName(a.key, b.key)), (t) => t.value, b.w, b.h).map(({ item, ...at }) => ({ tile: item, box: scaled(at, b.w, b.h, b.x, b.y) })) : []);

/** What an epic's card counts: where its open work stands, adding up to all of it, and the plans it is in. */
export function cardOf(sum: WorkSum, n: Names): { readonly stands: readonly (readonly [string, number, string])[]; readonly plans: readonly (readonly [string, string, number])[]; /** How much of it no plan holds. */ readonly free: number } {
  const plans = Object.entries(sum.plans).flatMap(([k, c]) => (n.plan[k] ? [[k, n.plan[k].title, c] as const] : [])).sort((a, b) => b[2] - a[2]);
  return {
    stands: [...(sum.you ? [['Needs you', sum.you, 'you'] as const] : []), ['Building now', sum.building, 'building'], ['Started, nobody on it', sum.rest, 'ready'], ['Not started', sum.open - sum.building - sum.you - sum.rest, 'shipped']],
    plans,
    free: sum.open - plans.reduce((t, x) => t + x[2], 0),
  };
}

/** What an item's card says of it, after its key. */
export const itemLine = (r: WorkRow): string => (r.state === 'building' ? 'Building now' : r.state === 'ready' && !resting(r) ? (r.go ?? 'Not started') : stateWord(r));
