/**
 * The shape of a hub in real use (DEV-3004): how much it holds, as numbers
 * only, taken from its census (VAN-3107), which counts from Postgres's own
 * statistics and reads no record. A shape keeps no name: a workspace is a
 * line of counts, busiest first, and nothing in it says whose. Its spreads
 * say how uneven the hub is, as numbers too.
 */
import type { Spread } from '../../packages/hub/src/load/census.ts';

/** The part of a census (`GET /api/v1/admin/load`, `view.census`) a shape is read from. */
export interface Census {
  readonly day: string;
  readonly tables: readonly { readonly name: string; readonly rows: number; readonly bytes: number }[];
  readonly spaces: readonly { readonly items: number; readonly events: number; readonly eventBytes: number; readonly documents: number }[];
  readonly eventTypes: readonly { readonly type: string; readonly count: number; readonly bytes: number }[];
  /** How uneven the hub is, by measure; a census from before spreads has none. */
  readonly spreads?: Readonly<Record<string, Spread>>;
}

/** How uneven the hub is, each a spread the census counted (census.ts SPREADS). */
export interface Spreads {
  readonly eventsPerItem?: Spread;
  readonly itemsPerOwner?: Spread;
  readonly partsPerParent?: Spread;
  readonly depth?: Spread;
  readonly bodyBytes?: Spread;
}

/** Each spread the shape keeps, by the census's name for it. */
const SPREAD_NAMES: Readonly<Record<keyof Spreads, string>> = {
  eventsPerItem: 'events-per-item',
  itemsPerOwner: 'items-per-owner',
  partsPerParent: 'parts-per-parent',
  depth: 'depth',
  bodyBytes: 'body-bytes',
};

/** One workspace's counts. */
export interface SpaceShape {
  readonly items: number;
  readonly events: number;
  readonly documents: number;
}

export interface Shape {
  /** The census day it was read from. */
  readonly counted: string;
  readonly people: number;
  /** Every workspace that holds anything, the one with the most items first. */
  readonly spaces: readonly SpaceShape[];
  readonly records: number;
  readonly comments: number;
  /** Links between items. */
  readonly links: number;
  /** The mean size of an event's text, in bytes: what a note or a body is sized by. */
  readonly textBytes: number;
  /** The share of events that are notes; the rest of an item's history is moves and watches. */
  readonly noteShare: number;
  /** How uneven the hub is; a shape without them spreads everything evenly around its means. */
  readonly spreads?: Spreads;
}

const rowsOf = (c: Census, table: string): number => Math.round(c.tables.find((t) => t.name === table)?.rows ?? 0);

/** Reads a shape from a census. Only counts cross: the census's workspace names stay behind. */
export function shapeOf(c: Census): Shape {
  const spaces = c.spaces
    .filter((s) => s.items + s.documents > 0)
    .map((s) => ({ items: s.items, events: s.events, documents: s.documents }))
    .sort((a, b) => b.items - a.items || b.documents - a.documents);
  const events = c.spaces.reduce((n, s) => n + s.events, 0);
  const eventBytes = c.spaces.reduce((n, s) => n + s.eventBytes, 0);
  const notes = c.eventTypes.find((t) => t.type === 'noted')?.count ?? 0;
  const typed = c.eventTypes.reduce((n, t) => n + t.count, 0);
  const spread = (name: string): Spread | undefined => {
    const s = c.spreads?.[name];
    return s ? { p10: s.p10, p50: s.p50, p90: s.p90, p99: s.p99, max: s.max } : undefined;
  };
  const spreads = Object.fromEntries(Object.entries(SPREAD_NAMES).flatMap(([key, name]) => (spread(name) ? [[key, spread(name)]] : [])));
  return {
    counted: c.day,
    people: rowsOf(c, 'users'),
    spaces,
    records: rowsOf(c, 'decisions'),
    comments: rowsOf(c, 'comments'),
    links: rowsOf(c, 'item_links'),
    textBytes: events ? Math.round(eventBytes / events) : 0,
    noteShare: typed ? Math.round((notes / typed) * 1000) / 1000 : 0,
    ...(Object.keys(spreads).length ? { spreads } : {}),
  };
}

/** What a shape adds up to, at a scale. */
export function totals(s: Shape, scale = 1): { people: number; workspaces: number; items: number; events: number; documents: number; records: number; comments: number; links: number } {
  const sum = (f: (x: SpaceShape) => number): number => s.spaces.reduce((n, x) => n + f(x), 0) * scale;
  return { people: s.people * scale, workspaces: s.spaces.length * scale, items: sum((x) => x.items), events: sum((x) => x.events), documents: sum((x) => x.documents), records: s.records * scale, comments: s.comments * scale, links: s.links * scale };
}

/**
 * A small shape for a new environment and for tests: a few people and
 * workspaces with a little of everything, so every page has something to
 * show. A template is built from it when no census is given.
 */
export const SMALL: Shape = {
  counted: 'made up',
  people: 6,
  spaces: [
    { items: 60, events: 600, documents: 8 },
    { items: 30, events: 240, documents: 4 },
    { items: 10, events: 50, documents: 2 },
  ],
  records: 12,
  comments: 20,
  links: 40,
  textBytes: 400,
  noteShare: 0.2,
};
