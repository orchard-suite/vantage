/**
 * How epics stand around one epic (VAN-3181): which come before it, which
 * come after, and which of those waits still stand. The hub reads the
 * epics and the waits between them (epic-route.ts) and keeps the ones on
 * this epic's way; the page lays them out from the same answer. Nothing
 * here reads anything.
 */

/** Where an epic or a part stands, as one square: shipped, under way, or still to do. */
export type Stand = 'shipped' | 'working' | 'later';

/** One epic and its parts. */
export interface EpicNode {
  readonly key: string;
  /** Its short name, or its title where it has none. */
  readonly name: string;
  readonly title: string;
  readonly url: string;
  /** The program it is in, by the slug and the name of its space. */
  readonly space: string;
  readonly program: string;
  readonly state: Stand;
  /** It is under way and not set to rest. */
  readonly moving?: true;
  /** Where each of its parts stands, shipped first. */
  readonly parts: readonly Stand[];
  /** Each part's area of the product and its feature, as places in the map's lists, or -1 for none. */
  readonly places?: readonly (readonly [area: number, feature: number])[];
  /** Each part's title, where a name for its square may be its own. */
  readonly titles?: readonly string[];
}

/** The epics in view, and each wait of one on another. */
export interface EpicMap {
  readonly here: string;
  readonly nodes: readonly EpicNode[];
  /** The waiter, what it waits on, and 1 while some of that wait still stands, by their places in `nodes`. */
  readonly waits: readonly (readonly [waiter: number, on: number, open: 0 | 1])[];
  readonly areas?: readonly string[];
  readonly features?: readonly string[];
}

/** One piece of work a wait names. */
export interface EpicNeed {
  readonly title: string;
  readonly done: boolean;
}

/** What one epic needs of the one in view, or the one in view of it. */
export interface EpicNeeds {
  /** The epic in view waits on that one. */
  readonly ours: boolean;
  readonly rows: readonly EpicNeed[];
}

/** One thing the epic in view waits on that has not shipped: some parts of another epic, or the whole of something. */
export interface EpicMust {
  readonly key: string;
  readonly name: string;
  readonly url: string;
  /** How many parts of it; absent when the whole of it is waited on. */
  readonly parts?: number;
}

/** What an epic's own page opens with: the epics on its way, and what the waits beside it name. */
export interface EpicRoute extends EpicMap {
  readonly needs: Readonly<Record<string, EpicNeeds>>;
  readonly must: readonly EpicMust[];
  /** How many programs have epics, for the widest view. */
  readonly programs: number;
  /** The program's map of its work, where its space has one. */
  readonly map?: string;
  /** The items a link of this epic names that the route already shows: a list of those links leaves them out. */
  readonly covers: readonly string[];
  /** Something on its way is not the reader's to see. */
  readonly hidden?: true;
}

const numberOf = (key: string): number => Number(key.slice(key.lastIndexOf('-') + 1));

/** Everything reached from `from` by `next`, without it. */
function reached(from: string, next: (k: string) => readonly string[]): Set<string> {
  const seen = new Set<string>();
  const todo = [from];
  while (todo.length) for (const n of next(todo.pop()!)) if (n !== from && !seen.has(n)) seen.add(n), todo.push(n);
  return seen;
}

/** The epics in order, as the drawing asks for them. */
export class EpicGraph {
  readonly here: EpicNode;
  readonly all: readonly string[];
  private readonly nodes: ReadonlyMap<string, EpicNode>;
  /** Every wait as the hub answered it, with whether it still stands. */
  private readonly raw = new Map<string, Map<string, boolean>>();
  /** What each epic comes right after: no wait that closes a loop, and none another wait already says, unless it still stands. */
  private readonly after = new Map<string, string[]>();
  private readonly before = new Map<string, string[]>();
  /** Everything before the epic in view, everything after it, and all of it with the epic itself. */
  readonly up: ReadonlySet<string>;
  readonly down: ReadonlySet<string>;
  readonly path: ReadonlySet<string>;
  private readonly sizes = new Map<string, number>();

  constructor(map: EpicMap) {
    this.nodes = new Map(map.nodes.map((n) => [n.key, n]));
    this.here = this.nodes.get(map.here)!;
    this.all = map.nodes.map((n) => n.key);
    for (const [w, on, open] of map.waits) {
      const [a, b] = [map.nodes[w]!.key, map.nodes[on]!.key];
      if (a === b) continue;
      const of = this.raw.get(a) ?? new Map<string, boolean>();
      this.raw.set(a, of.set(b, (of.get(b) ?? false) || open === 1));
    }
    // A wait that closes a loop is left out, the older work first; so is shipped work's wait on work still open, which held nothing.
    const chained = new Map<string, string[]>(this.all.map((k) => [k, []]));
    const next = (k: string): readonly string[] => chained.get(k) ?? [];
    for (const k of [...this.all].sort((a, b) => Number(this.open(a)) - Number(this.open(b)) || numberOf(a) - numberOf(b) || a.localeCompare(b)))
      for (const on of this.raw.get(k)?.keys() ?? []) if ((this.open(k) || !this.open(on)) && !reached(on, next).has(k)) chained.get(k)!.push(on);
    for (const k of this.all) this.before.set(k, []);
    for (const k of this.all) {
      const on = next(k);
      const kept = on.filter((a) => this.held(k, a) || !on.some((b) => b !== a && reached(b, next).has(a)));
      this.after.set(k, kept);
      for (const a of kept) this.before.get(a)!.push(k);
    }
    this.up = reached(this.here.key, (k) => this.afterOf(k));
    this.down = reached(this.here.key, (k) => this.beforeOf(k));
    this.path = new Set([this.here.key, ...this.up, ...this.down]);
  }

  node(k: string): EpicNode {
    return this.nodes.get(k)!;
  }
  open(k: string): boolean {
    return this.node(k).state !== 'shipped';
  }
  /** What an epic comes right after. */
  afterOf(k: string): readonly string[] {
    return this.after.get(k) ?? [];
  }
  /** What comes right after an epic. */
  beforeOf(k: string): readonly string[] {
    return this.before.get(k) ?? [];
  }
  /** Some of one epic still waits on some of another. */
  held(waiter: string, on: string): boolean {
    return this.raw.get(waiter)?.get(on) ?? false;
  }
  /** The epic waits on the other at all, now or before. */
  waits(waiter: string, on: string): boolean {
    return this.raw.get(waiter)?.has(on) ?? false;
  }

  /** How much comes before an epic. */
  private size(k: string): number {
    const had = this.sizes.get(k);
    if (had !== undefined) return had;
    const n = reached(k, (x) => this.afterOf(x)).size;
    this.sizes.set(k, n);
    return n;
  }
  rank(k: string): number {
    return { shipped: 0, working: 1, later: 2 }[this.node(k).state];
  }
  /** Shipped first, then under way, then to do; then by how much comes before, then the older. */
  readonly byPlan = (a: string, b: string): number => this.rank(a) - this.rank(b) || this.size(a) - this.size(b) || numberOf(a) - numberOf(b) || a.localeCompare(b);

  /** In the order they run: what an epic waits on always stands before it. */
  inOrder(keys: Iterable<string>): string[] {
    const left = new Set(keys);
    const sorted = [...left].sort(this.byPlan);
    const needs = new Map(sorted.map((k) => [k, [...reached(k, (x) => this.afterOf(x))].filter((x) => left.has(x))]));
    const out: string[] = [];
    while (left.size) {
      const k = sorted.find((x) => left.has(x) && !needs.get(x)!.some((n) => left.has(n))) ?? sorted.find((x) => left.has(x))!;
      out.push(k);
      left.delete(k);
    }
    return out;
  }

  /** The longest way from the epic in view, nearest first. */
  longest(side: 'before' | 'after'): string[] {
    const next = (k: string): readonly string[] => (side === 'before' ? this.afterOf(k) : this.beforeOf(k));
    const ways = new Map<string, string[]>();
    const go = (k: string): string[] => {
      const had = ways.get(k);
      if (had) return had;
      const way = [k, ...next(k).map(go).reduce<string[]>((a, b) => (b.length > a.length ? b : a), [])];
      ways.set(k, way);
      return way;
    };
    return go(this.here.key).slice(1);
  }

  /** One side of the way in steps, nearest first: each epic stands at its longest distance from the one in view, what still holds or waits first. */
  steps(side: 'before' | 'after'): string[][] {
    const set = side === 'before' ? this.up : this.down;
    const back = (k: string): readonly string[] => (side === 'before' ? this.beforeOf(k) : this.afterOf(k));
    const far = new Map<string, number>([[this.here.key, 0]]);
    const go = (k: string): number => {
      const had = far.get(k);
      if (had !== undefined) return had;
      const d = 1 + Math.max(...back(k).filter((x) => x === this.here.key || set.has(x)).map(go));
      far.set(k, d);
      return d;
    };
    const out: string[][] = [];
    for (const k of set) (out[go(k) - 1] ??= []).push(k);
    const holds = (k: string): number => Number(this.held(this.here.key, k) || this.held(k, this.here.key));
    return out.filter(Boolean).map((v) => v.sort((a, b) => holds(b) - holds(a) || this.rank(b) - this.rank(a) || this.byPlan(a, b)));
  }
}
