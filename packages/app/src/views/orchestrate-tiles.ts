/**
 * The map of Orchestrate (VAN-3180), pure: the open work in view as tiles,
 * an epic each in its program's box, or one item each inside an epic; what
 * color a tile takes by the thing the reader colors by; and what its card
 * counts. A tile's count is the rows its card and its list show.
 */
import { squarify } from '../../../hub/src/web/treemap.ts';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { Lens, WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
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
  readonly rows: readonly WorkRow[];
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

/** How a tile stands on what the reader colors by, and the words for it. */
function face(lens: Lens, rows: readonly WorkRow[], n: Names, p: OrchestratePage, today: string, epic?: string): { readonly tone: Tone; readonly says: string } {
  const building = rows.filter((r) => r.state === 'building').length;
  if (lens === 'state') {
    const tone = building ? 'build' : rows.some(resting) ? 'rest' : 'none';
    return { tone, says: rows.length === 1 && !epic ? '' : building ? `${building} building` : '' };
  }
  if (lens === 'sitting') {
    const e = epic && p.work?.epics.find((x) => x.key === epic);
    // An epic sits since work in it last shipped; an item, since it last changed.
    const days = e ? e.age : rows.length === 1 ? daysSince(rows[0]!.moved, today) : undefined;
    return { tone: days === undefined ? 'none' : days < 3 ? 'calm' : days <= 14 ? 'watch' : 'bad', says: days === undefined ? (e ? 'none shipped yet' : '') : days === 0 ? 'today' : count(days, 'day') };
  }
  if (lens === 'blocked') {
    const waits = rows.filter((r) => r.state === 'waiting').length;
    return { tone: !waits ? 'calm' : waits * 3 < rows.length ? 'watch' : 'bad', says: rows.length === 1 && !epic ? (waits ? 'waits' : '') : waits ? `${waits} of ${rows.length} wait` : 'none wait' };
  }
  if (lens === 'friction') {
    const snags = (epic && p.work?.epics.find((x) => x.key === epic)?.snags) || rows.reduce((t, r) => t + (r.snags ?? 0), 0);
    return { tone: snags < 2 ? 'calm' : snags < 5 ? 'watch' : 'bad', says: snags ? count(snags, 'snag') : 'no snags' };
  }
  const plans = [...new Set(rows.flatMap((r) => (r.plan && n.plan[r.plan] ? [r.plan] : [])))];
  const by = plans.flatMap((k) => p.work?.plans[k]?.by ?? []).sort().pop();
  const all = rows.every((r) => r.plan && n.plan[r.plan]);
  const late = by !== undefined && (daysSince(today, by) ?? 0) > 0;
  return { tone: !plans.length ? 'none' : late ? 'bad' : all ? 'calm' : 'watch', says: !plans.length ? 'in no plan' : by ? `${all ? '' : 'some '}by ${dayText(by, today)}` : all ? 'in a plan' : 'some in a plan' };
}

/** What the map draws of the rows in view: open work alone, never a request or what is out of the way. */
export const onMap = (v: InView): readonly WorkRow[] => v.rows.filter((r) => !r.request && !r.off && !r.closed && !r.epicItself && r.state !== 'aside');

function tileOf(key: string, title: string, rows: readonly WorkRow[], lens: Lens, n: Names, p: OrchestratePage, today: string, href?: string): Tile {
  const epic = href !== undefined;
  const f = face(lens, rows, n, p, today, epic ? key : 'loose');
  return { key, title, rows, value: rows.length, tone: f.tone, sub: `${rows.length} open${f.says ? `, ${f.says}` : ''}`, ...(href ? { href } : {}) };
}

/** The programs' boxes, each with its epics. */
export function programsOf(p: OrchestratePage, v: InView, n: Names, W: number, H: number, today: string): readonly Region[] {
  const lanes = new Map<string, Map<string, WorkRow[]>>();
  // An epic is one tile, in its own program's box, whatever programs its work is in; a map of one program holds that program's work alone.
  const home = new Map((p.work?.epics ?? []).map((e) => [e.key, e.lane]));
  for (const r of onMap(v)) {
    const k = r.epic && n.epic.has(r.epic) ? r.epic : '';
    const lane = p.program ?? home.get(k) ?? r.lane;
    if (!lane) continue;
    const at = lanes.get(lane) ?? lanes.set(lane, new Map()).get(lane)!;
    (at.get(k) ?? at.set(k, []).get(k)!).push(r);
  }
  const href = new Map((p.work?.epics ?? []).map((e) => [e.key, e.href]));
  const boxes = [...lanes].map(([id, epics]) => ({ id, epics, open: [...epics.values()].reduce((t, l) => t + l.length, 0) }));
  return squarify(boxes, (b) => b.open + 4, W, H).map(({ item: b, ...at }) => {
    const box = scaled(at, W, H);
    const inner = { x: box.x + 7, y: box.y + 29, w: Math.max(0, box.w - 14), h: Math.max(0, box.h - 36) };
    const tiles = [...b.epics].map(([k, rows]) => tileOf(k || looseId(b.id), k ? n.epic.get(k)! : 'In no epic', rows, p.lens, n, p, today, k ? href.get(k)! : undefined));
    return { id: b.id, name: n.lane.get(b.id) ?? b.id, open: b.open, box, tiles: laid(tiles, inner) };
  });
}

const SIZE: Readonly<Record<string, number>> = { s: 1, m: 1.7, l: 3, xl: 4 };

/** The rows inside an epic, or a place's work in no epic, one tile each. */
export function itemsOf(p: OrchestratePage, v: InView, n: Names, W: number, H: number, today: string): readonly { readonly tile: Tile; readonly box: Box }[] {
  const rows = onMap(v).filter((r) => (p.in!.startsWith('loose:') ? looseId(r.lane ?? '') === p.in && !(r.epic && n.epic.has(r.epic)) : r.epic === p.in));
  const tiles = rows.map((r): Tile => {
    const f = face(p.lens, [r], n, p, today);
    const plan = r.plan && n.plan[r.plan]?.title;
    return { key: r.key, title: r.title, rows: [r], value: SIZE[r.size?.toLowerCase() ?? ''] ?? 1, item: r, tone: f.tone, sub: [r.key, ...(f.says ? [f.says] : []), ...(plan && p.lens === 'state' ? [`in ${plan}`] : [])].join(' · ') };
  });
  return laid(tiles, { x: 0, y: 0, w: W, h: H });
}

const scaled = (t: Box, w: number, h: number, x = 0, y = 0): Box => ({ x: x + (t.x / 100) * w, y: y + (t.y / 100) * h, w: (t.w / 100) * w, h: (t.h / 100) * h });
const laid = (tiles: readonly Tile[], b: Box): readonly { readonly tile: Tile; readonly box: Box }[] => (b.w && b.h ? squarify(tiles, (t) => t.value, b.w, b.h).map(({ item, ...at }) => ({ tile: item, box: scaled(at, b.w, b.h, b.x, b.y) })) : []);

/** What an epic's card counts: where its open work stands, adding up to all of it, and the plans it is in. */
export function cardOf(rows: readonly WorkRow[], n: Names): { readonly stands: readonly (readonly [string, number, string])[]; readonly plans: readonly (readonly [string, string, number])[]; readonly free: readonly WorkRow[] } {
  const building = rows.filter((r) => r.state === 'building').length;
  const you = rows.filter((r) => r.state === 'you').length;
  const rest = rows.filter(resting).length;
  const plans = new Map<string, number>();
  for (const r of rows) if (r.plan && n.plan[r.plan]) plans.set(r.plan, (plans.get(r.plan) ?? 0) + 1);
  return {
    stands: [...(you ? [['Needs you', you, 'you'] as const] : []), ['Building now', building, 'building'], ['Started, nobody on it', rest, 'ready'], ['Not started', rows.length - building - you - rest, 'shipped']],
    plans: [...plans].map(([k, c]) => [k, n.plan[k]!.title, c] as const).sort((a, b) => b[2] - a[2]),
    free: rows.filter((r) => !(r.plan && n.plan[r.plan])),
  };
}

/** What an item's card says of it, after its key. */
export const itemLine = (r: WorkRow): string => (r.state === 'building' ? 'Building now' : r.state === 'ready' && !resting(r) ? 'Not started' : stateWord(r));
