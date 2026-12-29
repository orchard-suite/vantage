/**
 * The order a program's epics start in (VAN-3164 point 3). An epic is what
 * a person starts, so the order is worked out for the whole of each: what
 * its open parts wait on, followed to the end through every part between.
 * An epic may start when nothing it needs is unstarted work outside it; one
 * with a single free part that also needs three other epics may not, and
 * this says which. Pure: Orchestrate, a program's own read, Today, and a
 * new plan all ask this one function, so no two of them name another epic.
 */

/** An open item with no open part: what a builder takes. */
export interface OrderPart {
  readonly key: string;
  /** The epic it is under; none for work under no epic. */
  readonly epic?: string;
  /** The open things it waits on, by name: an item's key, or a ticket or a record, which nobody starts. */
  readonly waits: readonly string[];
  /** Someone started it: a builder is at it, or it starts by itself when it can. */
  readonly moving?: boolean;
  /** A builder could take it now. */
  readonly free?: boolean;
}

/** An epic, in the lineup's order. */
export interface OrderEpic {
  readonly key: string;
  /** What the epic itself waits on. It holds none of its parts, and it still says what comes first. */
  readonly waits?: readonly string[];
}

/** Unstarted work one epic needs from outside it: parts of another epic, or one item under none that is known here. */
export interface Need {
  readonly epic?: string;
  readonly parts: readonly string[];
}

/** Where one epic stands in the order. */
export interface EpicStart {
  readonly epic: string;
  /** 1 waits on no other open epic; each later step opens when the ones before it ship. */
  readonly step: number;
  /** The epics that hold what it waits on, whether or not they started. */
  readonly after: readonly string[];
  /** Its open parts, and how many of them nobody started. */
  readonly parts: number;
  readonly left: number;
  /** How many of those a builder could take now. */
  readonly free: number;
  /** The free part it begins at: the one with the most work behind it. */
  readonly first?: string;
  /** It may start whole: something in it is free, and nothing it needs is unstarted work outside it. */
  readonly clean: boolean;
  /** The open parts elsewhere that cannot start until something in it ships, and how many epics they are in. */
  readonly behind: number;
  readonly holds: number;
  readonly needs: readonly Need[];
}

const byKey = new Intl.Collator('en', { numeric: true }).compare;

/** Every key reached from some keys, those included only where a path leads back to them. */
function reach(from: Iterable<string>, next: (key: string) => readonly string[]): Set<string> {
  const seen = new Set<string>();
  const todo = [...from];
  for (let k = todo.pop(); k !== undefined; k = todo.pop())
    for (const n of next(k))
      if (!seen.has(n)) {
        seen.add(n);
        todo.push(n);
      }
  return seen;
}

/**
 * Every epic with open parts, first to start first: by step, then in the
 * first step by the lineup, and after it by how much waits behind each.
 * `under` names the open parts of an item that has some, so a wait on an
 * epic, or on a part with parts, is a wait on each of them.
 */
export function startOrder(parts: readonly OrderPart[], epics: readonly OrderEpic[], under: ReadonlyMap<string, readonly string[]> = new Map()): readonly EpicStart[] {
  const byName = new Map(parts.map((p) => [p.key, p]));
  const leaves = (name: string): readonly string[] => (byName.has(name) ? [name] : (under.get(name) ?? []).filter((k) => byName.has(k)));
  const waits = new Map(parts.map((p) => [p.key, p.waits.flatMap(leaves)]));
  const frees = new Map<string, string[]>();
  for (const [key, on] of waits) for (const k of on) (frees.get(k) ?? frees.set(k, []).get(k)!).push(key);
  const before = (k: string): readonly string[] => waits.get(k) ?? [];
  const after = (k: string): readonly string[] => frees.get(k) ?? [];

  const mine = new Map<string, OrderPart[]>();
  for (const p of parts) if (p.epic) (mine.get(p.epic) ?? mine.set(p.epic, []).get(p.epic)!).push(p);
  const known = new Set(epics.map((e) => e.key));

  const read = epics.flatMap((e, place) => {
    const own = mine.get(e.key);
    if (!own) return [];
    const inside = (k: string): boolean => byName.get(k)!.epic === e.key;
    const first = [...own.map((p) => p.key), ...(e.waits ?? []).flatMap(leaves)];
    const outside = [...new Set([...first, ...reach(first, before)])].filter((k) => !inside(k));
    const behind = [...reach(own.map((p) => p.key), after)].filter((k) => !inside(k));
    const needs = new Map<string, string[]>();
    for (const k of outside) {
      const p = byName.get(k)!;
      if (p.moving) continue;
      const by = p.epic && known.has(p.epic) ? p.epic : k;
      (needs.get(by) ?? needs.set(by, []).get(by)!).push(k);
    }
    const free = own.filter((p) => p.free && !p.moving).map((p) => ({ key: p.key, n: reach([p.key], after).size }));
    free.sort((a, b) => b.n - a.n || byKey(a.key, b.key));
    const start: Omit<EpicStart, 'step'> = {
      epic: e.key,
      after: [...new Set(outside.flatMap((k) => byName.get(k)!.epic ?? []))].filter((k) => known.has(k)),
      parts: own.length,
      left: own.filter((p) => !p.moving).length,
      free: free.length,
      ...(free[0] ? { first: free[0].key } : {}),
      clean: free.length > 0 && !needs.size,
      behind: behind.length,
      holds: new Set(behind.flatMap((k) => byName.get(k)!.epic ?? [])).size,
      needs: [...needs].map(([by, keys]) => ({ ...(known.has(by) ? { epic: by } : {}), parts: keys.sort(byKey) })),
    };
    return [{ start, place }];
  });

  // Each round takes the epics whose needs the rounds before it hold. Two epics that wait on parts of each other never clear, so the one that waits on the fewest goes next.
  const steps = new Map<string, number>();
  let rest = read;
  for (let step = 1; rest.length; step++) {
    const open = new Set(rest.map((r) => r.start.epic));
    const unmet = (r: (typeof read)[number]): number => r.start.after.filter((k) => open.has(k)).length + (step === 1 && r.start.needs.some((n) => !n.epic) ? 1 : 0);
    const least = Math.min(...rest.map(unmet));
    if (step > 1 || least === 0) for (const r of rest) if (unmet(r) === least) steps.set(r.start.epic, step);
    rest = rest.filter((r) => !steps.has(r.start.epic));
  }
  return read
    .map(({ start, place }) => ({ start: { ...start, step: steps.get(start.epic)! }, place }))
    .sort((a, b) => a.start.step - b.start.step || (a.start.step === 1 ? 0 : b.start.behind - a.start.behind || b.start.parts - a.start.parts) || a.place - b.place)
    .map((r) => r.start);
}

/** The epics that may start whole now, in the lineup. */
export const cleanStarts = (order: readonly EpicStart[]): readonly EpicStart[] => order.filter((e) => e.clean);

/** What one epic still needs from outside it, as a person is told: how many parts, the epics that hold them in the order they start in, and the part it all begins at. */
export interface StillNeeds {
  readonly parts: number;
  readonly epics: readonly { readonly key: string; readonly keys: readonly string[]; /** How many open parts it has in all. */ readonly of: number }[];
  /** Parts in no epic known here, by key; one the reader may not see has none. */
  readonly loose: readonly (string | undefined)[];
  readonly begins?: string;
}

export function stillNeeds(order: readonly EpicStart[], e: EpicStart): StillNeeds {
  const place = new Map(order.map((s, i) => [s.epic, i]));
  const epics = e.needs.flatMap((n) => (n.epic ? [{ key: n.epic, keys: n.parts, of: order[place.get(n.epic)!]?.parts ?? n.parts.length }] : [])).sort((a, b) => place.get(a.key)! - place.get(b.key)!);
  const loose = e.needs.filter((n) => !n.epic).flatMap((n): readonly (string | undefined)[] => (n.parts.length ? n.parts : [undefined]));
  const wanted = new Set(epics.flatMap((x) => x.keys));
  const begins = order.find((s) => s.first && wanted.has(s.first))?.first;
  return { parts: wanted.size + loose.length, epics, loose, ...(begins ? { begins } : {}) };
}

/** Some work in the order given, but for what waits, which comes after what it waits on: a wait on an epic is one on each of its parts named. */
export function inWaitOrder(parts: readonly { readonly key: string; readonly waits?: readonly string[] | undefined }[], keys: readonly string[], under: ReadonlyMap<string, readonly string[]> = new Map()): readonly string[] {
  const byName = new Map(parts.map((p) => [p.key, p]));
  const wanted = new Set(keys);
  const out = new Set<string>();
  const seen = new Set<string>();
  const add = (key: string): void => {
    if (seen.has(key)) return;
    seen.add(key);
    for (const w of byName.get(key)?.waits ?? []) for (const k of byName.has(w) ? [w] : (under.get(w) ?? [])) add(k);
    if (wanted.has(key)) out.add(key);
  };
  for (const k of keys) add(k);
  return [...out];
}
