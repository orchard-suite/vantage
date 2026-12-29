/**
 * The map of Orchestrate (VAN-3180), pure: the open work in view as tiles,
 * an epic each in its program's box, or one item each inside an epic; what
 * color a tile takes by the thing the reader colors by; and what its card
 * counts. A tile's count is the rows its card and its list show.
 */
import { squarify } from '../../../hub/src/web/treemap.ts';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { Lens, WorkRow, WorkSum } from '../../../hub/src/web/orchestrate-work-model.ts';
import { onMap, plus, sumUp, tilesIn } from '../../../hub/src/web/orchestrate-rest.ts';
import { count, dayText, resting, stateWord, type InView, type Names } from './orchestrate-model.ts';
import { looseId } from './orchestrate-picks.ts';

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
  if (lens === 'state') return { tone: sum.building ? 'build' : sum.rest ? 'rest' : 'none', says: sum.building && !of.item ? `${sum.building} building` : '' };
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

/** The map's work by epic and place: counted from the rows, or as the page counted it where it holds only the first of them. */
export const sumsOf = (p: OrchestratePage, v: InView): readonly { readonly epic?: string; readonly lane?: string; readonly sum: WorkSum; readonly rows?: readonly WorkRow[] }[] => (p.work?.rest ? (v.settled ? p.work.rest.tiles : []) : tilesIn(v.rows));

/** The programs' boxes, each with its epics. */
export function programsOf(p: OrchestratePage, v: InView, n: Names, W: number, H: number, today: string): readonly Region[] {
  interface Held {
    readonly sum: WorkSum;
    readonly rows: readonly WorkRow[];
  }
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
  const boxes = [...lanes].map(([id, epics]) => ({ id, epics, open: [...epics.values()].reduce((t, h) => t + h.sum.open, 0) })).sort((a, b) => byName(a.id, b.id));
  return squarify(boxes, (b) => b.open + 4, W, H).map(({ item: b, ...at }) => {
    const box = scaled(at, W, H);
    const inner = { x: box.x + 7, y: box.y + 29, w: Math.max(0, box.w - 14), h: Math.max(0, box.h - 36) };
    const tiles = [...b.epics].map(([k, h]): Tile => {
      const f = face(p.lens, h.sum, n, p, today, k ? { epic: k } : {});
      return { key: k || looseId(b.id), title: k ? n.epic.get(k)! : 'In no epic', ...h, lane: b.id, value: h.sum.open, tone: f.tone, sub: `${h.sum.open} open${f.says ? `, ${f.says}` : ''}`, ...(k ? { href: home.get(k)!.href } : {}) };
    });
    return { id: b.id, name: n.lane.get(b.id) ?? b.id, open: b.open, box, tiles: laid(tiles, inner) };
  });
}

const SIZE: Readonly<Record<string, number>> = { s: 1, m: 1.7, l: 3, xl: 4 };

/** The rows inside an epic, or a place's work in no epic, one tile each. */
export function itemsOf(p: OrchestratePage, v: InView, n: Names, W: number, H: number, today: string): readonly { readonly tile: Tile; readonly box: Box }[] {
  const rows = onMap(v.rows).filter((r) => (p.in!.startsWith('loose:') ? looseId(r.lane ?? '') === p.in && !(r.epic && n.epic.has(r.epic)) : r.epic === p.in));
  const tiles = rows.map((r): Tile => {
    const sum = sumUp([r]);
    const f = face(p.lens, sum, n, p, today, { item: r });
    const plan = r.plan && n.plan[r.plan]?.title;
    return { key: r.key, title: r.title, sum, rows: [r], ...(r.lane ? { lane: r.lane } : {}), value: SIZE[r.size?.toLowerCase() ?? ''] ?? 1, item: r, tone: f.tone, sub: [r.key, ...(f.says ? [f.says] : []), ...(plan && p.lens === 'state' ? [`in ${plan}`] : [])].join(' · ') };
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
