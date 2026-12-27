/**
 * How Orchestrate slices the open work (VAN-3180, VAN-5044 point 4): the
 * groups by program or epic, by state, and by when; what a tile and a row
 * say of it; and what starting a pick would do. The map and the List read
 * the same rows through these rules, so a tile and a group never count
 * apart. Pure, so both looks and their tests share one answer.
 */
import { LANE_WORD } from '../../../hub/src/desk/words.ts';
import { tileOf, whenId, SPRINT, type Lens, type WorkEpic, type WorkRow, type WorkState, type WorkSum } from '../../../hub/src/web/orchestrate-work-model.ts';
import type { OrchestrateHead, PlaceWork } from '../../../hub/src/web/orchestrate-zoom.ts';
import type { ZoomSprint } from '../../../hub/src/tracking/zoom-read.ts';
import type { WorkGroup } from '../../../hub/src/prefs/orchestrate.ts';
import { and, dayWords, daysOf } from './orchestrate-model.ts';

export const STATES = ['you', 'building', 'ready', 'waiting', 'aside'] as const satisfies readonly WorkState[];
export const STATE_WORD: Readonly<Record<WorkState, string>> = { you: 'Needs you', building: 'Building', ready: 'Ready', waiting: 'Waiting', aside: 'Set aside' };
/** Each state's color: set aside takes the quiet one shipped work has. */
export const STATE_COLOR: Readonly<Record<WorkState, string>> = { you: '--group-you', building: '--group-building', ready: '--group-ready', waiting: '--group-waiting', aside: '--group-shipped' };

export const LENS_WORD: Readonly<Record<Lens, string>> = { everything: 'Everything', state: 'State', sitting: 'Sitting', blocked: 'Blocked', friction: 'Friction' };

export const count = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

const LOOSE = '/loose';

/** The work of a page, with each name and each link between its parts found once. */
export interface Field {
  readonly rows: readonly WorkRow[];
  /** The open work no row here draws, counted by tile: each program the page opened without. */
  readonly sums: readonly WorkSum[];
  /** The places, and the tiles, some of whose work is counted and not here as rows. */
  readonly counted: { readonly lanes: ReadonlySet<string>; readonly tiles: ReadonlySet<string> };
  /** The page counts what it does not send, so a program's rows load when it opens. */
  readonly outline: boolean;
  readonly byKey: ReadonlyMap<string, WorkRow>;
  readonly epics: ReadonlyMap<string, WorkEpic>;
  readonly lanes: ReadonlyMap<string, string>;
  readonly sprints: ReadonlyMap<string, ZoomSprint>;
  readonly house: OrchestrateHead['house'];
  /** The epic a key falls in, whether it is an item, a part with parts of its own, or the epic. */
  readonly epicOf: (key: string) => string | undefined;
  /** The epics each epic's open parts wait on, and the ones that wait on it. */
  readonly on: ReadonlyMap<string, ReadonlySet<string>>;
  readonly by: ReadonlyMap<string, ReadonlySet<string>>;
}

/** The work of a page, with the rows of each place read since it opened (`loaded`, by place id) in place of its counts. */
export function fieldOf(m: Pick<OrchestrateHead, 'work' | 'lanes' | 'sprints' | 'house'>, loaded: ReadonlyMap<string, PlaceWork> = new Map()): Field {
  const { epics } = m.work;
  const id = (r: WorkRow): string => (r.off ? `${r.key} asks` : r.key);
  const seen = new Set(m.work.rows.map(id));
  const more = [...loaded.values()];
  const rows = more.length ? [...m.work.rows, ...more.flatMap((w) => w.rows.filter((r) => !seen.has(id(r))))] : m.work.rows;
  const under: Readonly<Record<string, string>> | undefined = more.length ? Object.assign({}, m.work.under, ...more.map((w) => w.under ?? {})) : m.work.under;
  const sums = (m.work.sums ?? []).filter((s) => !loaded.has(s.lane));
  const in_ = new Map(rows.flatMap((r) => (r.epic ? [[r.key, r.epic] as const] : [])));
  const known = new Map(epics.map((e) => [e.key, e]));
  const epicOf = (k: string): string | undefined => (known.has(k) ? k : (in_.get(k) ?? under?.[k]));
  const on = new Map<string, Set<string>>();
  const by = new Map<string, Set<string>>();
  const put = (m: Map<string, Set<string>>, k: string, v: string): void => void (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v);
  const link = (from: string, to: string | undefined): void => {
    if (!to || to === from) return;
    put(on, from, to);
    put(by, to, from);
  };
  for (const r of rows) for (const w of r.epic ? (r.waits ?? []) : []) link(r.epic!, epicOf(w));
  for (const [from, to] of m.work.links ?? []) link(from, to);
  return { rows, sums, counted: { lanes: new Set(sums.map((x) => x.lane)), tiles: new Set(sums.map((x) => x.tile)) }, outline: m.work.sums !== undefined, byKey: new Map(rows.filter((r) => !r.off).map((r) => [r.key, r])), epics: known, lanes: new Map(m.lanes.map((l) => [l.id, l.name])), sprints: new Map(m.sprints.filter((s) => s.state !== 'closed').map((s) => [s.key, s])), house: m.house, epicOf, on, by };
}

/** A tile's name: its epic, or the work of its place in no epic. */
export function tileName(f: Field, tile: string): string {
  if (!tile.endsWith(LOOSE)) return f.epics.get(tile)?.name ?? tile;
  const lane = f.lanes.get(tile.slice(0, -LOOSE.length));
  return lane ? `${lane}, no epic` : 'In no program';
}

/** Where the page is zoomed, as the rows read it. */
export interface Place {
  readonly zoom: OrchestrateHead['zoom'];
  readonly at?: string;
  readonly lane?: string;
}

/** Where an address zooms, when the work at hand says it; else nothing, and the page's own answer decides. */
export function placeAt(f: Field, at: string | undefined): Place | undefined {
  if (!at) return { zoom: 'all' };
  if (f.lanes.has(at)) return f.counted.lanes.has(at) ? undefined : { zoom: 'program', at, lane: at };
  const e = f.epics.get(at);
  return e && !f.counted.tiles.has(at) ? { zoom: 'epic', at, lane: e.lane } : undefined;
}

/** Whether a row is in the zoom in view. */
export const inPlace = (p: Place) => (r: WorkRow): boolean => (p.zoom === 'all' ? true : p.zoom === 'program' ? r.lane === p.at : p.zoom === 'sprint' ? r.plan === p.at : r.epic === p.at || r.key === p.at);

/** What a person narrowed the work to on this visit. */
export interface Narrow {
  /** Tiles, and items by key, out of sight for now. */
  readonly hidden: ReadonlySet<string>;
  readonly picks: ReadonlySet<string>;
  /** The List shows the picks alone. */
  readonly only: boolean;
}

/** Whether a row is out of sight: it is hidden, or its tile is. Zoomed to a tile's own epic, only an item hidden there is. */
const hiddenIn = (p: Place, hidden: ReadonlySet<string>) => (r: WorkRow): boolean => hidden.has(r.key) || (hidden.has(tileOf(r)) && p.at !== r.epic);

/** The rows a look draws: in place, and not hidden. The List keeps what needs the reader, hidden or not. */
export function rowsIn(f: Field, p: Place, n: Narrow, look: 'map' | 'list'): WorkRow[] {
  const list = look === 'list';
  const here = inPlace(p);
  const out = hiddenIn(p, n.hidden);
  return f.rows.filter((r) => here(r) && (!out(r) || (list && r.state === 'you')) && (!list || !n.only || n.picks.has(r.key)));
}

/** The counts a look draws beside its rows: in place, and not hidden. */
export function sumsIn(f: Field, p: Place, hidden: ReadonlySet<string>): WorkSum[] {
  const here = (s: WorkSum): boolean => (p.zoom === 'all' ? true : p.zoom === 'program' ? s.lane === p.at : p.zoom === 'epic' ? s.tile === p.at : false);
  return f.sums.filter((s) => here(s) && (!hidden.has(s.tile) || p.at === s.tile));
}

/** How many open items each state holds in some counts. */
export function stateCounts(sums: readonly WorkSum[]): Record<WorkState, number> {
  const n = { you: 0, building: 0, ready: 0, waiting: 0, aside: 0 };
  for (const s of sums) for (const [at, k] of Object.entries(s.n)) n[at.slice(at.lastIndexOf(' ') + 1) as WorkState] += k;
  return n;
}

/** The states the open work of an epic, or of one item, stands in. */
export const statesOf = (f: Field, key: string): Set<WorkState> =>
  new Set([...f.rows.filter((r) => r.epic === key || r.key === key).map((r) => r.state), ...f.sums.filter((s) => s.tile === key).flatMap((s) => (Object.entries(stateCounts([s])) as [WorkState, number][]).filter(([, n]) => n).map(([st]) => st))]);

/** A hidden tile, or a hidden item, as its chip reads. */
export function hiddenChip(f: Field, id: string): { readonly name: string; readonly open: number; readonly you: number } | undefined {
  const one = f.byKey.get(id);
  const rows = one && !f.epics.has(id) ? [one] : f.rows.filter((r) => tileOf(r) === id);
  const sums = one && !f.epics.has(id) ? [] : f.sums.filter((s) => s.tile === id);
  if (!rows.length && !sums.length) return undefined;
  const counted = Object.values(stateCounts(sums)).reduce((a, b) => a + b, 0);
  return { name: one && !f.epics.has(id) ? (one.short ?? one.title) : tileName(f, id), open: rows.filter((r) => !r.off).length + counted, you: rows.filter((r) => r.state === 'you').length };
}

/** What hiding the picks takes out of sight: each tile picked whole, and each other item alone. */
export function toHide(f: Field, picks: ReadonlySet<string>): string[] {
  const { tiles, rows } = pickOf(f, picks);
  const whole = new Set(tiles.filter((t) => f.rows.every((r) => r.off || tileOf(r) !== t || picks.has(r.key))));
  return [...whole, ...rows.filter((r) => !whole.has(tileOf(r))).map((r) => r.key)];
}

/** The grouping in force: an epic's items have no smaller part, so they group by state or when. */
export const groupIn = (p: Place, g: WorkGroup): WorkGroup => (g === 'program' && p.zoom === 'epic' ? 'state' : g);

/** One group of By when: its heading, and the time it falls under. */
export interface When {
  readonly id: string;
  readonly name: string;
  readonly under?: 'Now' | 'This week' | 'Next';
  readonly sprint?: ZoomSprint;
}


/** The groups of By when, now to later: each running sprint under Now, each draft under Next. */
export function whens(f: Field): readonly When[] {
  const sprint = (state: ZoomSprint['state'], under: 'Now' | 'Next'): When[] => [...f.sprints.values()].filter((s) => s.state === state).sort((a, b) => (a.end ?? '9').localeCompare(b.end ?? '9') || a.key.localeCompare(b.key)).map((s) => ({ id: `${SPRINT}${s.key}`, name: s.title, under, sprint: s }));
  return [
    { id: 'you', name: 'Needs you', under: 'Now' },
    ...sprint('running', 'Now'),
    { id: 'started', name: 'Started outside a sprint', under: 'Now' },
    { id: 'stopped', name: 'Stopped before it finished', under: 'This week' },
    { id: 'due', name: 'Due soon', under: 'This week' },
    { id: 'freed', name: 'Just came free', under: 'This week' },
    { id: 'week', name: 'Marked for now', under: 'This week' },
    ...sprint('draft', 'Next'),
    { id: 'next', name: 'In no sprint', under: 'Next' },
    { id: 'waiting', name: 'Waiting on other work' },
    { id: 'later', name: 'Later' },
    { id: 'aside', name: 'Set aside' },
  ];
}

/** When a row lands, by the id of its group. */
export const whenOf = (f: Field, r: WorkRow): string => whenId(r, (k) => f.sprints.has(k));

/* The map. */

export type Band = 'none' | 'calm' | 'watch' | 'bad';
const sitBand = (days: number | undefined): Band => (days === undefined ? 'none' : days < 3 ? 'calm' : days <= 14 ? 'watch' : 'bad');
const snagBand = (n: number): Band => (n < 2 ? 'calm' : n < 5 ? 'watch' : 'bad');
const waitBand = (waiting: number, open: number): Band => (!waiting ? 'calm' : waiting * 3 < open ? 'watch' : 'bad');

/** One epic, or a place's work in no epic, as the map draws it: how its rows in view stand. */
export interface Tile {
  /** Its own id on the map: an epic sits in more than one region when they are states or times, or programs it spans. */
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly title: string;
  readonly loose: boolean;
  readonly n: Readonly<Record<WorkState, number>>;
  /** Its open items, which size it. */
  readonly open: number;
  /** What sizes it on the map: its open items, or the rows of its slice. */
  readonly size: number;
  readonly age?: number;
  readonly snags: number;
  /** How many epics wait on it. */
  readonly holds: number;
  /** Its rows here: all of them, or where some of its work is only counted, the rows read. */
  readonly rows: readonly WorkRow[];
  /** The places some of its work is only counted in: its rows load when they open. */
  readonly counted?: readonly string[];
}

/** One item, at the zoom of its epic. */
export interface Part {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly title: string;
  readonly size: 1;
  readonly row: WorkRow;
}

export type Cell = Tile | Part;
export const isPart = (c: Cell): c is Part => 'row' in c;

/** The keys a press on a tile picks. */
export const keysOf = (c: Cell): string[] => (isPart(c) ? [c.row] : c.rows).filter((r) => !r.off).map((r) => r.key);

export interface Region {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  /** The place a press on its name zooms to. */
  readonly at?: string;
  readonly cells: readonly Cell[];
}

function split<T, R = WorkRow>(rows: readonly R[], by: (r: R) => T): Map<T, R[]> {
  const m = new Map<T, R[]>();
  for (const r of rows) (m.get(by(r)) ?? m.set(by(r), []).get(by(r))!).push(r);
  return m;
}

/** Some open work of one tile in one place, state, and time: one row, or a count of many. */
interface Bit {
  readonly tile: string;
  readonly lane?: string;
  readonly state: WorkState;
  readonly when: string;
  readonly n: number;
  /** How many of them are open items, past asks that are none. */
  readonly open: number;
  readonly snags: number;
  readonly row?: WorkRow;
}

/** The rows and the counts a look draws, as one list. */
function bitsOf(f: Field, rows: readonly WorkRow[], sums: readonly WorkSum[]): Bit[] {
  const bits: Bit[] = rows.map((r) => ({ tile: tileOf(r), ...(r.lane ? { lane: r.lane } : {}), state: r.state, when: whenOf(f, r), n: 1, open: r.off ? 0 : 1, snags: r.snags ?? 0, row: r }));
  for (const s of sums)
    Object.entries(s.n).forEach(([at, n], i) => {
      const cut = at.lastIndexOf(' ');
      bits.push({ tile: s.tile, lane: s.lane, state: at.slice(cut + 1) as WorkState, when: at.slice(0, cut), n, open: n, snags: i ? 0 : (s.snags ?? 0) });
    });
  return bits;
}

function tile(f: Field, key: string, bits: readonly Bit[], region: string, whole: boolean): Tile {
  const n = { you: 0, building: 0, ready: 0, waiting: 0, aside: 0 };
  for (const b of bits) n[b.state] += b.n;
  const rows = bits.flatMap((b) => b.row ?? []);
  const e = f.epics.get(key);
  const open = bits.reduce((sum, b) => sum + b.open, 0);
  const name = e || !whole ? tileName(f, key) : 'In no epic';
  return {
    id: whole && (!e || e.lane === region) ? key : `${region}|${key}`,
    key,
    name,
    title: e?.title ?? tileName(f, key),
    loose: !e,
    n,
    open,
    size: whole ? open : bits.reduce((sum, b) => sum + b.n, 0),
    ...(e?.age === undefined ? {} : { age: e.age }),
    snags: e ? (e.snags ?? 0) : bits.reduce((sum, b) => sum + b.snags, 0),
    holds: f.by.get(key)?.size ?? 0,
    rows,
    ...(rows.length < bits.length ? { counted: [...new Set(bits.flatMap((b) => (b.row || !b.lane ? [] : [b.lane])))] } : {}),
  };
}

/** A place with fewer open items than this is small: several share one region. */
const SMALL = 6;

/** The map's regions, each with its tiles, from the rows in view and the counts of what is not read. */
export function regionsOf(f: Field, p: Place, rows: readonly WorkRow[], by: WorkGroup, sums: readonly WorkSum[] = []): Region[] {
  const bits = bitsOf(f, rows, sums);
  const region = (id: string, name: string, list: readonly Bit[], at?: string): Region[] => {
    const whole = by === 'program';
    const cells: Cell[] = p.zoom === 'epic' ? list.flatMap((b): Part[] => (b.row ? [{ id: b.row.key, key: b.row.key, name: b.row.short ?? b.row.title, title: b.row.title, size: 1, row: b.row }] : [])) : [...split(list, (b) => b.tile)].map(([k, l]) => tile(f, k, l, id, whole)).filter((t) => t.size > 0);
    return cells.length ? [{ id, name, size: cells.reduce((s, c) => s + c.size, 0), cells, ...(at ? { at } : {}) }] : [];
  };
  if (by === 'state') return STATES.flatMap((s) => region(s, STATE_WORD[s], bits.filter((b) => b.state === s)));
  if (by === 'when') {
    const at = split(bits, (b) => b.when);
    return whens(f).flatMap((w) => region(w.id, w.name, at.get(w.id) ?? []));
  }
  const all = [...split(bits, (b) => b.lane)].flatMap(([lane, l]) => region(lane ?? '', f.lanes.get(lane ?? '') ?? 'In no program', l, lane));
  if (p.zoom !== 'all') return all;
  const small = all.filter((r) => r.size < SMALL);
  if (small.length < 2) return all;
  const cells = small.flatMap((r) => r.cells.map((c) => (!isPart(c) && c.loose ? { ...c, name: r.name } : c)));
  return [...all.filter((r) => r.size >= SMALL), { id: 'small', name: `${small.length} small spaces`, size: cells.reduce((s, c) => s + c.size, 0), cells }];
}

/** How a thing said of a tile reads: the reader's, a builder's, a warning, a worry, or a link to other work. */
export type Tone = 'you' | 'building' | 'watch' | 'bad' | 'link';
export interface Said {
  readonly text: string;
  readonly tone?: Tone;
}
const banded = (b: Band, text: string): Said => (b === 'bad' || b === 'watch' ? { text, tone: b } : { text });

/** Every fact of a big tile, each with its name. */
export const factsOf = (t: Tile): readonly (readonly [string, Said])[] => [
  ['Needs you', t.n.you ? { text: count(t.n.you, 'thing'), tone: 'you' } : { text: 'Nothing' }],
  ['Building', t.n.building ? { text: count(t.n.building, 'part'), tone: 'building' } : { text: 'Nobody' }],
  ['Waiting', t.n.waiting ? banded(waitBand(t.n.waiting, t.open), `${t.n.waiting} of ${t.open}`) : { text: 'None' }],
  ...(t.holds ? [['Holds up', { text: count(t.holds, 'epic'), tone: 'link' }] as const] : []),
  ...(t.loose ? [] : [['Sitting', t.age === undefined ? { text: 'None shipped' } : t.age === 0 ? { text: 'Shipped today' } : banded(sitBand(t.age), count(t.age, 'day'))] as const]),
  ...(t.snags ? [['Friction', banded(snagBand(t.snags), count(t.snags, 'snag'))] as const] : []),
];

/** What a middling tile says: only what stands out. */
export const chipsOf = (t: Tile): readonly Said[] => [
  ...(t.n.you ? [{ text: `${t.n.you} need${t.n.you === 1 ? 's' : ''} you`, tone: 'you' as const }] : []),
  ...(t.n.building ? [{ text: `${t.n.building} building`, tone: 'building' as const }] : []),
  ...(waitBand(t.n.waiting, t.open) === 'bad' ? [{ text: `${t.n.waiting} wait${t.n.waiting === 1 ? 's' : ''}`, tone: 'bad' as const }] : []),
  ...(t.holds ? [{ text: `holds up ${t.holds}`, tone: 'link' as const }] : []),
  ...(!t.loose && t.age !== undefined && sitBand(t.age) === 'bad' ? [{ text: `${t.age} d still`, tone: 'bad' as const }] : []),
  ...(snagBand(t.snags) === 'bad' ? [{ text: `${t.snags} snags`, tone: 'bad' as const }] : []),
];

/** The one fact a tile says when the map shows one thing. */
export function oneFact(t: Tile, lens: Exclude<Lens, 'everything'>): string {
  if (lens === 'state') return t.n.you ? `${t.n.you} need${t.n.you === 1 ? 's' : ''} you` : t.n.building ? 'Building' : t.n.ready ? 'Nobody on it' : t.n.waiting ? 'Waiting' : 'Set aside';
  if (lens === 'sitting') return t.loose ? '' : t.age === undefined ? 'None shipped' : count(t.age, 'day');
  if (lens === 'blocked') return t.n.waiting ? `${t.n.waiting} of ${t.open} wait${t.n.waiting === 1 ? 's' : ''}` : 'Nothing waits';
  return count(t.snags, 'snag');
}

/** A tile's color: a state, a part of one over the plain tile, or a band. */
export interface Face {
  readonly color?: string;
  /** How much of the color, in percent, over the plain tile; all of it when absent. */
  readonly part?: number;
}
const tint = (s: WorkState, part: number): Face => ({ color: STATE_COLOR[s], part });
const slice = (s: WorkState): Face => tint(s, s === 'ready' ? 18 : s === 'aside' ? 12 : 28);
const BAND: Readonly<Record<Band, Face>> = { none: {}, calm: {}, watch: { color: STATE_COLOR.ready }, bad: { color: STATE_COLOR.waiting } };

export function faceOf(c: Cell, lens: Lens, by: WorkGroup): Face {
  if (isPart(c)) return slice(c.row.state);
  if (lens === 'everything') {
    // Grouped by state, a tile holds one state alone.
    if (by === 'state') return slice(STATES.find((st) => c.n[st]) ?? 'ready');
    if (c.n.you) return tint('you', 26);
    if (c.n.building) return tint('building', 26);
    return waitBand(c.n.waiting, c.open) === 'bad' ? tint('waiting', 15) : {};
  }
  if (lens === 'state') {
    if (c.n.you) return { color: STATE_COLOR.you };
    if (c.n.building) return { color: STATE_COLOR.building };
    if (c.loose) return {};
    return c.n.ready ? { color: STATE_COLOR.ready } : c.n.waiting ? { color: STATE_COLOR.waiting } : {};
  }
  return BAND[lens === 'sitting' ? (c.loose ? 'none' : sitBand(c.age)) : lens === 'blocked' ? waitBand(c.n.waiting, c.open) : snagBand(c.snags)];
}

/** The lines between tiles: from what is waited on to what waits, and which end the picked one is. */
export interface Link {
  readonly from: string;
  readonly to: string;
  readonly kind: 'on' | 'by';
}
export const linksOf = (f: Field, tiles: readonly string[]): Link[] => tiles.flatMap((k) => [...[...(f.on.get(k) ?? [])].map((from): Link => ({ from, to: k, kind: 'on' })), ...[...(f.by.get(k) ?? [])].map((to): Link => ({ from: k, to, kind: 'by' }))]);

/* The List. */

const HORIZON: Readonly<Record<string, number>> = { now: 0, next: 1, later: 2 };
const byKey = (a: WorkRow, b: WorkRow): number => a.key.localeCompare(b.key, 'en', { numeric: true });

/** Rows in the order a person takes them: their asks as the Inbox orders them, what is building, what frees the most, then by horizon. A Show of one thing orders by it. */
export function sortRows(rows: readonly WorkRow[], lens: Lens): WorkRow[] {
  const frees = (r: WorkRow): number => r.frees ?? 0;
  const waits = (r: WorkRow): number => r.waits?.length ?? 0;
  const snags = (r: WorkRow): number => r.snags ?? 0;
  if (lens === 'sitting') return [...rows].sort((a, b) => (a.moved ?? '9').localeCompare(b.moved ?? '9') || byKey(a, b));
  if (lens === 'blocked') return [...rows].sort((a, b) => waits(b) - waits(a) || frees(b) - frees(a) || byKey(a, b));
  if (lens === 'friction') return [...rows].sort((a, b) => snags(b) - snags(a) || byKey(a, b));
  return [...rows].sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6) || Number(b.state === 'building') - Number(a.state === 'building') || frees(b) - frees(a) || (HORIZON[a.horizon ?? ''] ?? 3) - (HORIZON[b.horizon ?? ''] ?? 3) || byKey(a, b));
}

/** What a row says of itself, by what the page shows. */
export function rowFacts(r: WorkRow, lens: Lens, group: string): Said[] {
  const ask: Said[] = r.state === 'you' ? [{ text: r.ask ? LANE_WORD[r.ask] : 'Needs you', tone: 'you' }] : [];
  if (lens === 'sitting') return [...ask, ...(r.moved ? [{ text: `moved ${dayWords(r.moved)}` }] : [])];
  if (lens === 'friction') return [...ask, { text: r.snags ? count(r.snags, 'snag') : 'no snags' }];
  const waits = r.waits?.length ?? 0;
  const stands: Said[] =
    r.state === 'building'
      ? [{ text: r.says ?? 'Building', tone: 'building' }]
      : r.state === 'waiting'
        ? [{ text: r.says ?? `waits on ${count(waits || 1, 'item')}`, tone: 'bad' }]
        : r.state === 'aside'
          ? group === 'aside' ? [] : [{ text: 'Set aside' }]
          : r.state === 'ready'
            ? [{ text: r.says ?? (r.started ? 'Started, nobody on it' : 'Ready') }]
            : [];
  return [...ask, ...stands, ...(r.due ? [{ text: r.due === 'late' ? 'late' : 'due soon', tone: 'bad' as const }] : []), ...(r.frees ? [{ text: `frees ${r.frees}`, tone: 'link' as const }] : [])];
}

/** What a group's heading offers beside its count. */
export type GroupAct = { readonly kind: 'inbox'; readonly text: string } | { readonly kind: 'start-freed'; readonly keys: readonly string[] } | { readonly kind: 'link'; readonly text: string; readonly href: string } | { readonly kind: 'zoom'; readonly at: string } | { readonly kind: 'sprout'; readonly text: string; readonly ask: string };

/** One group of the List, as its heading reads and its rows sort. */
export interface ListGroup {
  readonly id: string;
  readonly name: string;
  readonly n: number;
  readonly rows: readonly WorkRow[];
  /** The heading over it and the groups beside it, said once, with how many they all hold. */
  readonly under?: { readonly name: string; readonly n: number };
  readonly hint?: Said;
  /** Rows shown before the rest fold. */
  readonly cap: number;
  /** Opens as its heading alone. */
  readonly folded?: true;
  readonly you?: true;
  readonly act?: GroupAct;
  /** A sentence under the heading, with the one ask it makes of Sprout. */
  readonly review?: { readonly text: string; readonly ask: string };
}

const MOVES_LATER = 'moves when something else is done';
const REVIEW_KEYS = 3;

/** Work in review with nobody on it, as one sentence and one ask. */
function reviewOf(rows: readonly WorkRow[]): ListGroup['review'] {
  const in_ = rows.filter((r) => r.review);
  if (in_.length < 2) return undefined;
  const keys = in_.map((r) => r.key);
  return { text: `${in_.length} items sit in review: ${keys.slice(0, REVIEW_KEYS).join(', ')}${keys.length > REVIEW_KEYS ? `, and ${keys.length - REVIEW_KEYS} more` : ''}.`, ask: `Review these ${in_.length} items with me as a set: ${keys.join(', ')}. What does each need to pass?` };
}

/** A sprint's line: its days and how far along it is; at a narrower zoom, its days alone. */
function sprintHint(s: ZoomSprint, rows: readonly WorkRow[], whole: boolean): string {
  const days = daysOf(s).replace(/^./, (c) => c.toUpperCase());
  if (!whole) return `${days}.`;
  const left = s.items - s.shipped;
  const started = rows.filter((r) => r.started || r.state === 'building').length;
  const far = s.shipped ? `${s.shipped} of ${s.items} shipped${left === 1 ? ', one is left' : ''}` : `${count(s.items, 'item')}${started ? `, ${started} already started` : ''}`;
  return `${days}. ${s.state === 'draft' ? 'Draft. ' : ''}${far}`;
}

function laterHint(rows: readonly WorkRow[]): string {
  const when = rows.filter((r) => !r.horizon).length;
  const size = rows.filter((r) => !r.size).length;
  return [when ? `${when} say${when === 1 ? 's' : ''} no when` : '', size ? `${size} say${size === 1 ? 's' : ''} no size` : ''].filter(Boolean).join(', ');
}

/** The List's groups in the order a person reads them. */
export function groupsOf(f: Field, p: Place, rows: readonly WorkRow[], by: WorkGroup, lens: Lens, yours: boolean): ListGroup[] {
  const sorted = (l: readonly WorkRow[]): WorkRow[] => sortRows(l, lens);
  const asks = (l: readonly WorkRow[], cap: number): Omit<ListGroup, 'id' | 'name' | 'under'> => ({ n: l.length, rows: sorted(l), cap, you: true, act: { kind: 'inbox', text: l.length === 1 ? 'Answer it' : 'Answer them' } });
  if (by === 'state')
    return STATES.flatMap((s): ListGroup[] => {
      const l = rows.filter((r) => r.state === s);
      if (!l.length) return [];
      const at = { id: s, name: STATE_WORD[s], n: l.length, rows: sorted(l) };
      if (s === 'you') return [{ ...at, ...asks(l, 4) }];
      if (s === 'ready') return [{ ...at, hint: { text: 'nobody is on it' }, cap: 8 }];
      if (s === 'waiting') return [{ ...at, hint: { text: MOVES_LATER }, cap: 4 }];
      return [s === 'aside' ? { ...at, hint: { text: 'on the shelf' }, cap: 3, folded: true } : { ...at, cap: 5 }];
    });
  if (by === 'when') {
    const at = split(rows, (r) => whenOf(f, r));
    const defs = whens(f);
    const total = new Map<string, number>();
    for (const w of defs) if (w.under) total.set(w.under, (total.get(w.under) ?? 0) + (at.get(w.id)?.length ?? 0));
    return defs.flatMap((w): ListGroup[] => {
      const l = at.get(w.id) ?? [];
      if (!l.length) return [];
      const review = reviewOf(l);
      const g = { id: w.id, name: yours && w.id === 'next' ? 'Next' : w.name, n: l.length, rows: sorted(l), ...(w.under && !yours ? { under: { name: w.under, n: total.get(w.under)! } } : {}), ...(review ? { review } : {}) };
      if (w.id === 'you') return [{ ...g, ...asks(l, 3) }];
      if (w.id === 'freed') return [{ ...g, hint: { text: 'what they waited on is done' }, cap: 2, act: { kind: 'start-freed', keys: l.map((r) => r.key) } }];
      if (w.sprint) return [{ ...g, hint: { text: sprintHint(w.sprint, l, p.zoom === 'all') }, cap: 2, act: { kind: 'link', text: 'Open sprint', href: w.sprint.href } }];
      if (w.id === 'waiting') return [{ ...g, hint: { text: MOVES_LATER }, cap: 3, ...(yours ? {} : { folded: true as const }) }];
      if (w.id === 'aside') return [{ ...g, hint: { text: 'on the shelf' }, cap: 3, folded: true }];
      if (w.id === 'later') {
        const hint = laterHint(l);
        return [{ ...g, ...(hint ? { hint: { text: hint } } : {}), cap: 3, act: { kind: 'sprout', text: 'Sort them with Sprout', ask: `${l.length} items of mine are not started and do not say when. Help me sort them: which come next, which come later, and which to drop.` } }];
      }
      return [{ ...g, cap: 3 }];
    });
  }
  const need = (l: readonly WorkRow[]): { hint?: Said } => {
    const n = l.filter((r) => r.state === 'you').length;
    return n ? { hint: { text: `${n} need${n === 1 ? 's' : ''} you`, tone: 'you' } } : {};
  };
  const open = (l: readonly WorkRow[]): number => l.filter((r) => !r.off).length;
  const biggest = (a: readonly [unknown, readonly WorkRow[]], b: readonly [unknown, readonly WorkRow[]]): number => b[1].length - a[1].length;
  if (p.zoom !== 'all') return [...split(rows, tileOf)].sort(biggest).map(([k, l]) => ({ id: k, name: f.epics.get(k)?.name ?? 'In no epic', n: open(l), rows: sorted(l), ...need(l), cap: 3, ...(f.epics.has(k) ? { act: { kind: 'zoom' as const, at: k } } : {}) }));
  return [...split(rows, (r) => r.lane)].sort(biggest).map(([k, l]) => ({ id: k ?? LOOSE, name: f.lanes.get(k ?? '') ?? 'In no program', n: open(l), rows: sorted(l), ...need(l), cap: 4, ...(k && f.lanes.has(k) ? { act: { kind: 'zoom' as const, at: k } } : {}) }));
}

/* What a pick would do. */

export interface PickRead {
  readonly rows: readonly WorkRow[];
  /** What the picks are called: up to three whole tiles, one item, or how many. */
  readonly name: string;
  readonly sub: string;
  /** The picks a start may take now, the one that frees the most first. */
  readonly ready: readonly WorkRow[];
  /** How many of them begin at once; the rest line up. */
  readonly begin: number;
  readonly best?: WorkRow;
  readonly you: number;
  readonly waits: number;
  /** Where the waiting picks wait: work outside the pick, by name. */
  readonly waitsOn: string;
  /** The picks as a lineup reads them: a whole epic by its key, else each item. */
  readonly lineup: readonly string[];
  readonly tiles: readonly string[];
}

/** What the picks hold and what starting them would do. */
export function pickOf(f: Field, picks: ReadonlySet<string>): PickRead {
  const rows = [...picks].flatMap((k) => f.byKey.get(k) ?? []);
  const tiles = [...new Set(rows.map(tileOf))];
  const whole = new Set(tiles.filter((t) => f.rows.every((r) => r.off || tileOf(r) !== t || picks.has(r.key))));
  const ready = rows.filter((r) => r.state === 'ready').sort((a, b) => (b.frees ?? 0) - (a.frees ?? 0));
  const waiting = rows.filter((r) => r.state === 'waiting');
  const free = f.house.of === undefined ? ready.length : Math.max(0, f.house.of - f.house.at);
  const names = tiles.map((t) => tileName(f, t));
  const joined = rows.length > 1 && whole.size === tiles.length && tiles.length < 4;
  const on = [...new Set(waiting.flatMap((r) => r.waits ?? []).filter((k) => !picks.has(k)).flatMap((k) => f.epicOf(k) ?? []))].filter((k) => !whole.has(k));
  const best = ready[0];
  return {
    rows,
    name: joined ? and(names) : rows.length === 1 ? (rows[0]!.short ?? rows[0]!.title) : `${rows.length} picked`,
    sub: joined || rows.length === 1 ? `${count(rows.length, 'item')} picked` : `${names.slice(0, 2).join(' and ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''}`,
    ready,
    begin: Math.min(free, ready.length),
    ...(best && (best.frees ?? 0) > 1 ? { best } : {}),
    you: rows.filter((r) => r.state === 'you').length,
    waits: waiting.length,
    waitsOn: and(on.slice(0, 2).map((k) => tileName(f, k))),
    lineup: [...tiles.filter((t) => whole.has(t) && f.epics.has(t)), ...rows.filter((r) => !(whole.has(tileOf(r)) && r.epic)).map((r) => r.key)],
    tiles,
  };
}
