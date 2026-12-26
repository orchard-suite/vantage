/**
 * The map at the head of Orchestrate's Epics look (VAN-3180 point 10): each
 * place a region, each epic and each group of work in no epic a tile sized
 * by its open parts. The lens only colors the tiles, so the shape stays
 * where the person learned it: State (the five groups), Sitting (days since
 * a part shipped), Blocked (the share of open parts that wait on other
 * work), and Friction (snags in the days the hub adds up). Pure, so the
 * picture and its tests read the same facts from one rule.
 */
import type { ScheduleCard } from '@vantage/layout';
import { GROUP_WORD, GROUPS, type Group } from '@vantage/layout/groups';
import type { Lens, ZoomTerrain } from '../../../hub/src/web/orchestrate-terrain.ts';
import { plain, type Board, type Epic } from './orchestrate-model.ts';

export type { Lens };
export const LENS_WORD: Readonly<Record<Lens, string>> = { state: 'State', sitting: 'Sitting', blocked: 'Blocked', friction: 'Friction' };

/** A tile's look in a lens: a color, or stripes where the lens has nothing to say. */
export type Fill = { readonly group: Group } | { readonly band: Band } | { readonly none: true };
export type Band = 'calm' | 'watch' | 'bad';

export interface Tile {
  readonly key: string;
  readonly name: string;
  /** Open parts: the tile's size. */
  readonly open: number;
  readonly href: string;
  /** An epic, or a group of work in no epic. */
  readonly loose: boolean;
  readonly fill: Fill;
  /** What the lens says of it, in words. */
  readonly fact: string;
  /** What a group of items says beside its count; nothing where its count says it all. */
  readonly kept?: string;
  /** What the tip says: its head, then each fact as a name and its words. */
  readonly tip: { readonly head: string; readonly rows: readonly (readonly [string, string])[] };
}

export interface Region {
  readonly id: string;
  readonly name: string;
  readonly open: number;
  readonly epics: number;
  /** Its items in no epic; none counted where it keeps plain lists. */
  readonly loose: number;
  readonly tiles: readonly Tile[];
}

export interface Terrain {
  readonly regions: readonly Region[];
  /** Programs with no open work in a lineup, by name. */
  readonly empty: readonly string[];
}

/** Sections shown one by one before the rest fold into one tile. */
const SECTIONS_SHOWN = 6;
/** A space outside a program, with no epic and fewer open items, folds with the others into one region. */
const SMALL_SPACE = 10;
const DAY_MS = 86_400_000;

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const sitBand = (d: number): Band => (d < 3 ? 'calm' : d <= 14 ? 'watch' : 'bad');
const shareBand = (n: number, of: number): Band => (!n ? 'calm' : n * 3 < of ? 'watch' : 'bad');
const snagBand = (n: number): Band => (n < 2 ? 'calm' : n < 5 ? 'watch' : 'bad');
const daysSince = (at: string, now: number): number => Math.max(0, Math.floor((now - Date.parse(at)) / DAY_MS));

/** The legend of each lens, in its colors. */
export function legendOf(lens: Lens, days: number): readonly { readonly fill: Fill; readonly word: string }[] {
  if (lens === 'state') return GROUPS.map((g) => ({ fill: { group: g }, word: GROUP_WORD[g] }));
  if (lens === 'sitting')
    return [
      { fill: { band: 'calm' }, word: 'A part shipped in 3 days' },
      { fill: { band: 'watch' }, word: '3 to 14 days' },
      { fill: { band: 'bad' }, word: 'Over 14 days' },
      { fill: { none: true }, word: 'No part shipped yet' },
    ];
  if (lens === 'blocked')
    return [
      { fill: { band: 'calm' }, word: 'Nothing waits' },
      { fill: { band: 'watch' }, word: 'Under a third wait' },
      { fill: { band: 'bad' }, word: 'A third or more wait on other work' },
    ];
  return [
    { fill: { band: 'calm' }, word: '0 or 1 snag' },
    { fill: { band: 'watch' }, word: '2 to 4' },
    { fill: { band: 'bad' }, word: `5 or more in ${days} days` },
  ];
}

interface Facts {
  readonly state: readonly [Fill, string];
  readonly sitting: readonly [Fill, string];
  readonly blocked: readonly [Fill, string];
  readonly friction: readonly [Fill, string];
}

function epicFacts(e: Epic, t: ZoomTerrain, now: number): Facts {
  const s = e.stream;
  const blocked = e.run.filter((c) => c.waitsOn.length).length;
  const last = s.recent[0]?.at;
  const d = last ? daysSince(last, now) : undefined;
  const snags = t.friction[s.key] ?? 0;
  const state =
    e.group === 'you' ? `${plural(e.counts.you, 'part')} wait${e.counts.you === 1 ? 's' : ''} on you` : e.group === 'building' ? 'Building' : e.group === 'waiting' ? 'Every open part waits on other work' : e.standing.word === 'Not started' ? 'Not started' : 'Ready, nobody on it';
  return {
    state: [{ group: e.group }, state],
    sitting: d === undefined ? [{ none: true }, 'No part shipped yet'] : [{ band: sitBand(d) }, `${plural(d, 'day')} since a part shipped`],
    blocked: [{ band: shareBand(blocked, e.run.length) }, blocked ? `${blocked} of ${e.run.length} wait on other work` : 'Nothing waits'],
    friction: [{ band: snagBand(snags) }, `${plural(snags, 'snag')} in ${t.days} days`],
  };
}

function looseFacts(cards: readonly ScheduleCard[], shipped: string | undefined, t: ZoomTerrain, now: number, word: string): Facts {
  const blocked = cards.filter((c) => c.waitsOn.length).length;
  const snags = cards.reduce((n, c) => n + (t.friction[c.key] ?? 0), 0);
  const d = shipped ? daysSince(shipped, now) : undefined;
  return {
    state: [{ band: 'calm' }, word],
    sitting: d === undefined ? [{ none: true }, `Nothing shipped in ${t.shippedDays} days`] : [{ band: sitBand(d) }, `${plural(d, 'day')} since an item shipped`],
    blocked: [{ band: shareBand(blocked, cards.length) }, blocked ? `${blocked} of ${cards.length} wait on other work` : 'Nothing waits'],
    friction: [{ band: snagBand(snags) }, `${plural(snags, 'snag')} in ${t.days} days, across ${plural(cards.length, 'item')}`],
  };
}

const lensRows = (f: Facts): (readonly [string, string])[] => (Object.keys(LENS_WORD) as Lens[]).map((l) => [LENS_WORD[l], f[l][1]] as const);

/** What a group of items that no epic holds is called: work in no epic, or, where the place keeps plain lists, its open work. */
const LOOSE = 'In no epic';
const LISTED = 'Open work';

/** The items of one place that no epic holds, as its sections where its items carry one: the biggest one by one, the rest as one tile. */
function looseGroups(cards: readonly ScheduleCard[], section: ZoomTerrain['section'], word: string): readonly { readonly name: string; readonly section?: string; readonly cards: readonly ScheduleCard[] }[] {
  if (!cards.some((c) => section[c.key])) return cards.length ? [{ name: word, cards }] : [];
  const by = new Map<string, ScheduleCard[]>();
  for (const c of cards) {
    const s = section[c.key] ?? '';
    by.set(s, [...(by.get(s) ?? []), c]);
  }
  const named = [...by.entries()].filter(([s]) => s).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const shown = named.slice(0, SECTIONS_SHOWN).map(([s, list]) => ({ name: s, section: s, cards: list }));
  const rest = named.slice(SECTIONS_SHOWN);
  const none = by.get('') ?? [];
  return [
    ...shown,
    ...(rest.length ? [{ name: `${rest.length} more sections`, cards: rest.flatMap(([, list]) => list) }] : []),
    ...(none.length ? [{ name: 'No section', cards: none }] : []),
  ];
}

/** The map of the zoom in view, in a lens, at `now`. */
export function terrainOf(b: Board, t: ZoomTerrain, lens: Lens, href: (at: string) => string, now = Date.now()): Terrain {
  const shippedOf = (lane: string, section?: string): string | undefined => t.looseShipped.find((x) => x.lane === lane && x.section === section)?.at;
  const placed = b.programs.map((p) => {
    const epics = b.epics.filter((e) => e.program.id === p.id && e.stream.open > 0);
    const lists = plain(b, p.id);
    const word = lists ? LISTED : LOOSE;
    const cards = Object.values(p.cards).filter((c) => lists || !c.stream);
    const tiles: Tile[] = [
      ...epics.map((e): Tile => {
        const s = e.stream;
        const f = epicFacts(e, t, now);
        const rows = [['Program', `${p.name} · ${s.key}`], ['Parts', `${s.open} open, ${s.shipped} shipped`], ...lensRows(f)] as const;
        return { key: s.key, name: s.title, open: s.open, href: href(s.key), loose: false, fill: f[lens][0], fact: f[lens][1], tip: { head: s.title, rows } };
      }),
      ...looseGroups(cards, t.section, word).map((g): Tile => {
        const f = looseFacts(g.cards, shippedOf(p.id, g.section), t, now, word);
        const rows = [['Items', lists ? String(g.cards.length) : `${g.cards.length}, in no epic`], ...lensRows(f)] as const;
        const kept = lens !== 'state' ? f[lens][1] : lists ? undefined : 'no epic';
        return { key: `${p.id}/${g.name}`, name: g.name, open: g.cards.length, href: href(p.id), loose: true, fill: f[lens][0], fact: f[lens][1], ...(kept ? { kept } : {}), tip: { head: `${p.name}: ${g.name}`, rows } };
      }),
    ];
    return { id: p.id, name: p.name, program: b.lanes.get(p.id)?.program ?? !p.id.startsWith('space:'), epics: epics.length, loose: lists ? 0 : cards.length, lists, tiles };
  });
  const open = (tiles: readonly Tile[]): number => tiles.reduce((n, x) => n + x.open, 0);
  const small = placed.filter((r) => !r.program && !r.epics && r.tiles.length && open(r.tiles) < SMALL_SPACE);
  const fold = small.length > 1;
  const regions: Region[] = placed
    .filter((r) => r.tiles.length && !(fold && small.includes(r)))
    .map((r) => ({ id: r.id, name: r.name, open: open(r.tiles), epics: r.epics, loose: r.loose, tiles: r.tiles }));
  if (fold) {
    // Each small space is one tile of the region, named for the space, with all its open work.
    const tiles = small.map((r): Tile => {
      const first = r.tiles[0]!;
      const n = open(r.tiles);
      return { ...first, key: r.id, name: r.name, open: n, tip: { head: r.name, rows: [['Items', r.lists ? String(n) : `${n}, in no epic`], ...first.tip.rows.slice(1)] } };
    });
    regions.push({ id: 'small', name: `${small.length} small spaces`, open: open(tiles), epics: 0, loose: small.reduce((n, r) => n + r.loose, 0), tiles });
  }
  const empty = placed.filter((r) => r.program && !r.lists && !r.tiles.length).map((r) => r.name);
  return { regions: regions.sort((a, z) => z.open - a.open || a.name.localeCompare(z.name)), empty };
}
