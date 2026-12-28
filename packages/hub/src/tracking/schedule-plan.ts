/**
 * The Schedule's plan of one program (VAN-3166), worked out with no read:
 * each builder a lane, at work or on its way, carrying started work's items in
 * the program's lineup (VAN-5055), each card as long as its size's
 * likely time from now; free slots for the room the program's limit
 * leaves, one held at the limit; the lines no builder carries in a tray; each
 * initiative with what it shipped and the started work that carries it; and a
 * start for every open item, as the program's builders would take them in
 * order. schedule.ts reads the facts and calls it.
 */
import { STUCK_QUIET, type Starting, type ScheduleCard, type ScheduleLane, type ScheduleLine, type ScheduleProgram, type ScheduleShipped, type ScheduleShippedPart, type ScheduleStream, type ScheduleTime } from '@vantage/layout';
import type { StateClass } from '@vantage/model';

/** The fewest minutes a card at work still takes, so a card past its size keeps a face. */
const LEAST = 5;
/** The most open items one program's answer holds. */
export const PROGRAM_ITEMS = 300;

/** An open item as the plan reads it. */
export interface PlanItem {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly short?: string;
  readonly url: string;
  /** Its kind, by address. */
  readonly kind?: string;
  readonly state: string;
  readonly stateText: string;
  readonly class: StateClass;
  readonly size?: string;
  readonly horizon?: string;
  readonly parentId?: string;
  /** Its place in the program's lineup; none for an item in no initiative. */
  readonly at?: number;
  /** The open items it waits on, by key. */
  readonly waits: readonly string[];
  readonly frees: number;
  readonly asked: boolean;
  /** Started once and nobody on it (VAN-3164). */
  readonly resting: boolean;
  /** The run that claims it now, and since when. */
  readonly claimRun?: string;
  readonly claimedAt?: string;
  /** Someone holds it by hand. */
  readonly held: boolean;
  readonly time: ScheduleTime;
  /** Where its start stands, while no builder holds it. */
  readonly starting?: Starting;
  /** The group of started work that start is in, by id. */
  readonly startedIn?: string;
  /** The sprint it is planned in, by key. */
  readonly plan?: string;
}

/** A run of the program at work now. */
export interface PlanRun {
  readonly id: string;
  readonly name: string;
  readonly live: boolean;
  readonly heard: string;
  /** Its turn ended and it waits for its person. */
  readonly waits: boolean;
  /** The item it claims now, by key. */
  readonly claimed?: string;
  /** What it was handed, by key. */
  readonly handout: readonly string[];
  readonly handoutName?: string;
  /** The started work it works (VAN-3172 point 2), by its group's key: what it started, or was handed. */
  readonly group?: string;
}

/** A group of started work (go.ts) and its items, by key, in the order they were started: a running plan's, a walk-in, or one conversation's starts. */
export interface PlanGroup {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly goals: readonly string[];
  /** A walk-in (VAN-3172): it counts against the walk-in limit, never the cap. */
  readonly walkIn?: true;
  /** The running plan that started it (VAN-3211): a person knows the work by the plan's name, so the plan stands for it. */
  readonly plan?: { readonly key: string; readonly title: string; readonly url: string };
}

/** An item finished today, and the run that last claimed it. */
export interface PlanDone extends ScheduleShipped {
  readonly run?: string;
}

/** What one initiative shipped: how many parts, and the newest. */
export interface PlanShipped {
  readonly shipped: number;
  readonly recent: readonly ScheduleShippedPart[];
}

export interface PlanInput {
  readonly program: Pick<ScheduleProgram, 'id' | 'name' | 'url' | 'open' | 'cap' | 'why' | 'until' | 'walkins' | 'steer' | 'asks' | 'names'>;
  readonly items: readonly PlanItem[];
  /** Each item's epic across every program in view, by key: an epic may span programs (VAN-3211). */
  readonly epics?: ReadonlyMap<string, string | undefined>;
  /** What each initiative shipped, by its top item's key. */
  readonly parts?: ReadonlyMap<string, PlanShipped>;
  /** An item a run sheet reads as an initiative of its own, though it sits under another (VAN-3181). */
  readonly top?: string;
  readonly runs: readonly PlanRun[];
  readonly groups: readonly PlanGroup[];
  readonly done: readonly PlanDone[];
  readonly now: number;
}

/** Words a person typed as one sentence: a capital first, a stop last. */
const sentence = (s: string): string => {
  const t = s.trim();
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}`;
};

const minutes = (ms: number): number => Math.max(0, Math.round(ms / 60_000));

/** The program's open items in its lineup: each initiative's place first, then the rest by key. */
function ordered(items: readonly PlanItem[]): PlanItem[] {
  const num = (k: string): number => Number(k.slice(k.lastIndexOf('-') + 1)) || 0;
  return items
    .map((i) => ({ i, at: i.at ?? Infinity, n: num(i.key) }))
    .sort((a, b) => (a.at === b.at ? a.n - b.n : a.at - b.at))
    .map((x) => x.i);
}

/** The outermost open ancestor of each item: its initiative (VAN-3165), or `top` for the items under it. An item with no parent and no parts is work under no initiative. */
export function streamsOf(items: readonly Pick<PlanItem, 'id' | 'key' | 'parentId'>[], stop?: string): Map<string, string | undefined> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const parents = new Set(items.flatMap((i) => (i.parentId && byId.has(i.parentId) ? [i.parentId] : [])));
  const out = new Map<string, string | undefined>();
  for (const i of items) {
    let top = i;
    const seen = new Set<string>();
    while (top.key !== stop && top.parentId && byId.has(top.parentId) && !seen.has(top.id)) {
      seen.add(top.id);
      top = byId.get(top.parentId)!;
    }
    out.set(i.key, top === i && !parents.has(i.id) ? undefined : top.key);
  }
  return out;
}

/** Why an open item cannot start now, or none. */
function blockOf(i: PlanItem): string | undefined {
  if (i.waits.length) return `waits on ${i.waits.join(', ')}`;
  if (i.asked) return 'waits on the answer to its question';
  if (i.held || i.claimRun) return 'held';
  return undefined;
}

export function planProgram(input: PlanInput): ScheduleProgram {
  const { program, now } = input;
  const all = ordered(input.items);
  const byKey = new Map(all.map((i) => [i.key, i]));
  const byId = new Map(all.map((i) => [i.id, i]));
  const stream = streamsOf(all, input.top);
  const hasParts = new Set(all.flatMap((i) => (i.parentId ? [i.parentId] : [])));
  const leaves = all.filter((i) => !hasParts.has(i.id));
  const rank = new Map(all.map((i, n) => [i.key, n + 1]));
  const leavesUnder = (key: string): PlanItem[] => leaves.filter((l) => l.key === key || stream.get(l.key) === key || ancestorOf(byId, l, key));

  // Each builder at work is a lane (VAN-3172 point 1): the started work it runs, planned or a walk-in. A builder with no go on file still shows: its handout as started work, one claimed item as a walk-in.
  const lanes: { lane: Omit<ScheduleLane, 'likely' | 'late'>; run?: PlanRun }[] = [];
  const carried = new Set<string>();
  // An item whose builder is on its way is that builder's: no other lane of its group takes it.
  const coming = leaves.filter((i) => i.starting?.step === 'opening');
  for (const i of coming) carried.add(i.key);
  for (const r of input.runs.filter((x) => x.live && (x.claimed === undefined || byKey.has(x.claimed) || x.handout.some((k) => byKey.has(k)) || input.groups.some((o) => o.key === x.group)))) {
    const claimed = r.claimed ? byKey.get(r.claimed) : undefined;
    // A run works the group its own gos are in; else the group whose item it claims.
    const group = input.groups.find((o) => o.key === r.group) ?? (claimed ? input.groups.find((o) => o.goals.some((g) => g === claimed.key || ancestorOf(byId, claimed, g))) : undefined);
    const take = (keys: readonly string[]): string[] => {
      const picked = [...new Set(keys)].filter((k) => byKey.has(k) && !carried.has(k)).sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
      const first = claimed && picked.includes(claimed.key) ? [claimed.key] : claimed && !carried.has(claimed.key) ? [claimed.key] : [];
      const cards = [...first, ...picked.filter((k) => !first.includes(k))];
      for (const k of cards) carried.add(k);
      return cards;
    };
    const builder = { run: r.id, name: r.name, heard: r.heard, live: r.live };
    if (group) {
      const goals = group.goals.filter((g) => byKey.has(g));
      // The item under way stands for the item its builder claims.
      const cards = take(goals.map((g) => (claimed && ancestorOf(byId, claimed, g) ? claimed.key : g)));
      lanes.push({ lane: { id: `run:${r.id}`, kind: group.walkIn ? 'walk-in' : 'started', key: group.key, title: group.title, url: group.url, builder, cards, done: [], group: group.id }, run: r });
    } else if (r.handout.some((k) => byKey.has(k))) {
      const cards = take(r.handout.flatMap((k) => (hasParts.has(byKey.get(k)?.id ?? '') ? leavesUnder(k).map((l) => l.key) : [k])));
      const first = byKey.get(r.handout.find((k) => byKey.has(k)) ?? '');
      lanes.push({ lane: { id: `run:${r.id}`, kind: 'started', ...(first ? { url: first.url } : {}), title: r.handoutName ?? first?.title ?? r.name, builder, cards, done: [] }, run: r });
    } else if (claimed) {
      lanes.push({ lane: { id: `run:${r.id}`, kind: 'walk-in', title: claimed.title, url: claimed.url, builder, cards: take([claimed.key]), done: [] }, run: r });
    }
  }
  // A builder on its way has its lane before it checks in, with no run to name yet.
  for (const i of coming) {
    if (i.starting?.step !== 'opening') continue;
    const group = input.groups.find((o) => o.id === i.startedIn);
    lanes.push({ lane: { id: `start:${i.key}`, kind: group ? 'started' : 'walk-in', ...(group ? { key: group.key, url: group.url, group: group.id } : { url: i.url }), title: group?.title ?? i.title, starting: i.starting, cards: [i.key], done: [] } });
  }
  // A walk-in counts against its own limit, never the cap (VAN-3172 point 4).
  const working = lanes.filter((l) => l.lane.kind !== 'walk-in').length;
  // A free slot is room to start work, never a builder that finished (VAN-3166 point 2): the limit less the builders at work, one held slot at the limit, or one slot where no limit holds.
  const held = program.cap !== undefined && working >= program.cap ? (program.why ? sentence(program.why) : `The program runs ${program.cap} builder${program.cap === 1 ? '' : 's'} at once.`) : undefined;
  const room = program.cap === undefined ? 1 : held ? 1 : program.cap - working;
  for (let n = 0; n < room; n++) lanes.push({ lane: { id: `slot:${n}`, kind: 'free', title: 'Free slot', cards: [], done: [], ...(held ? { held } : {}) } });
  const shippedBy = new Map<string, PlanDone[]>();
  for (const d of input.done) if (d.run) shippedBy.set(d.run, [...(shippedBy.get(d.run) ?? []), d]);

  // Cards in each lane run one after another from now; a card at work counts from when it was taken.
  const start = new Map<string, number>();
  const end = new Map<string, number>();
  const late = new Map<string, number>();
  const live = new Map<string, NonNullable<ScheduleCard['live']>>();
  const placed: ScheduleLane[] = lanes.map(({ lane, run }) => {
    let at = 0;
    let atLate = 0;
    for (const k of lane.cards) {
      const i = byKey.get(k)!;
      let likely = i.time.likely;
      let worst = i.time.late;
      if (run && i.claimRun === run.id) {
        const since = i.claimedAt ?? run.heard;
        const took = minutes(now - Date.parse(since));
        const quiet = minutes(now - Date.parse(run.heard));
        likely = Math.max(LEAST, likely - took);
        worst = Math.max(likely, worst - took);
        live.set(k, { since, heard: run.heard, quiet, stuck: quiet > STUCK_QUIET && took > i.time.likely, ...(run.waits ? { waits: true } : {}) });
      }
      start.set(k, at);
      at += likely;
      atLate += worst;
      end.set(k, at);
      late.set(k, atLate);
    }
    const done = run ? (shippedBy.get(run.id) ?? []) : [];
    return { ...lane, done: done.map(shipped), likely: at, late: atLate };
  });
  const inLane = new Map(placed.flatMap((l) => l.cards.map((k) => [k, l.id] as const)));
  const laneRuns = new Set(placed.flatMap((l) => (l.id.startsWith('run:') ? [l.id.slice(4)] : [])));

  // Every other open item starts as the program's builders free up, in order, after what it waits on.
  const slots = placed.filter((l) => l.builder?.live || l.starting).map((l) => l.likely);
  if (!slots.length) slots.push(0);
  const slotsLate = placed.filter((l) => l.builder?.live || l.starting).map((l) => l.late);
  if (!slotsLate.length) slotsLate.push(0);
  for (const i of leaves) {
    if (inLane.has(i.key)) continue;
    const after = Math.max(0, ...i.waits.map((w) => end.get(w) ?? 0));
    const afterLate = Math.max(0, ...i.waits.map((w) => late.get(w) ?? 0));
    const s = slots.indexOf(Math.min(...slots));
    const from = Math.max(slots[s]!, after);
    start.set(i.key, from);
    end.set(i.key, from + i.time.likely);
    slots[s] = from + i.time.likely;
    const sl = slotsLate.indexOf(Math.min(...slotsLate));
    slotsLate[sl] = Math.max(slotsLate[sl]!, afterLate) + i.time.late;
    late.set(i.key, slotsLate[sl]!);
  }

  const critical = criticalOf(leaves);
  const cardOf = (i: PlanItem): ScheduleCard => {
    const says = [...(i.resting ? ['paused'] : []), ...(i.asked ? ['asks a question'] : [])];
    const s = stream.get(i.key);
    const under = input.epics?.get(i.key);
    const l = live.get(i.key);
    return {
      key: i.key,
      title: i.title,
      ...(i.short ? { short: i.short } : {}),
      url: i.url,
      ...(i.kind ? { kind: i.kind } : {}),
      rank: rank.get(i.key) ?? 0,
      ...(i.size ? { size: i.size } : {}),
      time: i.time,
      state: i.state,
      stateText: i.stateText,
      class: i.class,
      ...(i.horizon ? { horizon: i.horizon } : {}),
      ...(s ? { stream: s } : under ? { under } : {}),
      waitsOn: i.waits,
      frees: i.frees,
      critical: critical.has(i.key),
      start: start.get(i.key) ?? 0,
      end: end.get(i.key) ?? i.time.likely,
      lateEnd: late.get(i.key) ?? i.time.late,
      ...(says.length ? { says } : {}),
      ...(inLane.has(i.key) ? { lane: inLane.get(i.key)! } : {}),
      ...(l ? { live: l } : (i.held || i.claimRun) ? { held: true as const } : {}),
      ...(i.starting ? { starting: i.starting } : {}),
      ...(i.plan ? { plan: i.plan } : {}),
    };
  };
  const shown = [...new Set([...leaves.slice(0, PROGRAM_ITEMS).map((i) => i.key), ...inLane.keys()])];
  const cards = Object.fromEntries(shown.map((k) => [k, cardOf(byKey.get(k)!)]));
  // A wait's title travels only where no card here names it.
  const { names: allNames, ...own } = program;
  const names = Object.fromEntries(Object.entries(allNames ?? {}).filter(([k]) => !cards[k] && shown.some((s) => cards[s]!.waitsOn.includes(k))));
  return {
    ...own,
    ...(Object.keys(names).length ? { names } : {}),
    lanes: placed,
    tray: trayOf(leaves, stream, byKey, inLane, rank, input.epics),
    streams: streamsIn(leaves, stream, byKey, placed, input),
    shipped: input.done.filter((d) => !d.run || !laneRuns.has(d.run)).map(shipped),
    folded: !placed.some((l) => l.builder?.live || l.starting),
    order: leaves.slice(0, PROGRAM_ITEMS).map((i) => i.key),
    cards,
    more: Math.max(0, leaves.length - PROGRAM_ITEMS),
  };
}

/** The program's longest chain of waits, by likely time: the items that set when its last waiting item can finish. None where no item waits on another. */
export function criticalOf(items: readonly PlanItem[]): Set<string> {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const memo = new Map<string, number>();
  const chain = (k: string, seen: Set<string>): number => {
    const known = memo.get(k);
    if (known !== undefined) return known;
    const i = byKey.get(k);
    if (!i || seen.has(k)) return 0;
    seen.add(k);
    const v = i.time.likely + Math.max(0, ...i.waits.map((w) => chain(w, seen)));
    seen.delete(k);
    memo.set(k, v);
    return v;
  };
  let top: PlanItem | undefined;
  for (const i of items) if (i.waits.some((w) => byKey.has(w)) && (!top || chain(i.key, new Set()) > chain(top.key, new Set()))) top = i;
  const out = new Set<string>();
  for (let at = top; at && !out.has(at.key); ) {
    out.add(at.key);
    const next: string | undefined = at.waits.filter((w) => byKey.has(w)).sort((a, b) => chain(b, new Set()) - chain(a, new Set()))[0];
    at = next ? byKey.get(next) : undefined;
  }
  return out;
}

const shipped = (d: PlanDone): ScheduleShipped => ({ key: d.key, title: d.title, ...(d.url ? { url: d.url } : {}), ...(d.release ? { release: d.release } : {}) });

/** Whether `key` is an ancestor of the item, among the program's open items. */
function ancestorOf(byId: ReadonlyMap<string, PlanItem>, i: PlanItem, key: string): boolean {
  const seen = new Set<string>();
  for (let at = i.parentId ? byId.get(i.parentId) : undefined; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
    seen.add(at.id);
    if (at.key === key) return true;
  }
  return false;
}

/** Each initiative (VAN-3180), in the order its first open part stands: its top item, what it shipped, and the started work that carries it, by a lane at work or a go on its parts. */
function streamsIn(leaves: readonly PlanItem[], stream: ReadonlyMap<string, string | undefined>, byKey: ReadonlyMap<string, PlanItem>, lanes: readonly ScheduleLane[], input: PlanInput): ScheduleStream[] {
  const open = new Map<string, number>();
  for (const l of leaves) {
    const k = stream.get(l.key);
    if (k) open.set(k, (open.get(k) ?? 0) + 1);
  }
  return [...open].flatMap(([k, parts]) => {
    const top = byKey.get(k);
    if (!top) return [];
    const lane = lanes.find((l) => l.kind === 'started' && l.key && l.cards.some((c) => stream.get(c) === k));
    const held = lane?.group ? input.groups.find((o) => o.id === lane.group) : undefined;
    const found = held ?? input.groups.find((o) => o.goals.some((g) => g === k || stream.get(g) === k));
    const by = found?.plan ?? (lane?.key ? { key: lane.key, title: lane.title, ...(lane.url ? { url: lane.url } : {}) } : found);
    const done = input.parts?.get(k);
    return [{ key: top.key, title: top.title, ...(top.short ? { short: top.short } : {}), url: top.url, ...(top.horizon ? { horizon: top.horizon } : {}), open: parts, shipped: done?.shipped ?? 0, recent: done?.recent ?? [], ...(top.held || top.claimRun ? { held: true as const } : {}), ...(top.class === 'in-progress' ? { started: true as const } : {}), ...(by ? { startedBy: { key: by.key, title: by.title, ...(by.url ? { url: by.url } : {}) } } : {}) }];
  });
}

/** Each initiative no builder carries, in the order its first item stands, with what it holds and what keeps it waiting. */
function trayOf(leaves: readonly PlanItem[], stream: ReadonlyMap<string, string | undefined>, byKey: ReadonlyMap<string, PlanItem>, inLane: ReadonlyMap<string, string>, rank: ReadonlyMap<string, number>, epics: PlanInput['epics']): ScheduleLine[] {
  const lines = new Map<string, PlanItem[]>();
  const carried = new Set<string>();
  for (const l of leaves) {
    const s = stream.get(l.key) ?? '';
    if (inLane.has(l.key)) carried.add(s);
    const line = lines.get(s);
    if (line) line.push(l);
    else lines.set(s, [l]);
  }
  const out: ScheduleLine[] = [];
  for (const [s, items] of lines) {
    if (carried.has(s) && s !== '') continue;
    const open = items.filter((i) => !inLane.has(i.key));
    if (!open.length) continue;
    const top = s ? byKey.get(s) : undefined;
    const first = open.find((i) => !blockOf(i));
    const why = first ? undefined : blockOf(open[0]!);
    const across = top ? 0 : open.filter((i) => epics?.get(i.key)).length;
    out.push({
      ...(top ? { key: top.key, title: top.title, url: top.url, ...(top.horizon ? { horizon: top.horizon } : {}) } : { title: across ? 'Work under no epic of this program' : 'Work under no epic' }),
      open: open.length,
      ...(across ? { across } : {}),
      likely: open.reduce((n, i) => n + i.time.likely, 0),
      atRest: open.filter((i) => i.resting).length,
      ...(first ? { first: { key: first.key, title: first.short ?? first.title, rank: rank.get(first.key) ?? 0, url: first.url } } : {}),
      ...(why ? { blocks: open.length > 1 ? `Every item ${why === 'held' ? 'is held' : why}` : why } : {}),
      frees: Math.max(0, ...open.map((i) => i.frees)),
    });
  }
  return out.sort((a, b) => (a.first?.rank ?? Infinity) - (b.first?.rank ?? Infinity));
}
