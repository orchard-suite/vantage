/**
 * What the check makes of one group of started work in one pass, with no
 * write (VAN-5041 points 10 to 13): the news for the conversation that
 * started it, the items to start or start again, the items that stopped
 * twice, whose move each item is, each item's tries, and whether the work
 * is done. go-check.ts acts on it.
 */
import type { EventData } from './state.ts';
import { LET_GO, TRY_AGAIN } from './hub-questions.ts';
import { inOneOrder } from './next.ts';
import type { Limit } from './fuse.ts';
import { closed, named, onProof, started, type Goal, type OpenQuestion } from './go-goals.ts';
import { MACHINE, NUDGE_MINUTES, seatOf, TRIES, type GoMove } from './go.ts';
import { couldNotStart, spentAll, stoppedTimes, YOURS, type NewsLine } from './wake-words.ts';

/** An item event as the check reads it. */
export interface PassEvent {
  readonly position: string;
  readonly item_id: string;
  readonly type: EventData['type'];
  readonly data: EventData;
  readonly actor_kind: string;
  readonly actor_id: string | null;
}

/** What the started work says of an item its builder did not open for. */
export const failedLine = (g: Pick<Goal, 'key' | 'title'>, why: string): string => `${named(g)} could not start: ${why}. Press Start to try it again.`;
/** A run that ended this way left its work undone. */
const STOPPED_RUN = new Set(['failed', 'aborted', 'budget']);
/** A claim that ended this way left its work undone: its run is gone, its builder's turn ended, or its machine cut it off by starting again (rest.ts). A run that went quiet (`lost`) is nudged first, and one its person's own session let go of settles for `NUDGE_MINUTES`. */
const STOPPED_CLAIM = new Set(['lapsed', 'rested', 'restarted']);

/** The group as the check works it out: the running plan it is, if one. */
export interface Group {
  /** The running plan it is, as a link with its title: it stays open while the plan runs, as work joins it. */
  readonly carries?: string;
  /** The plan it is a piece of, running or not, as words. */
  readonly within?: string;
}

/** The pass's lines in the three parts a woken turn tells. */
export type Parts = Readonly<Record<'shipped' | 'next' | 'waits', readonly string[]>>;

/** What a start that failed is known by, so a later pass that finds it still down says nothing new. */
export const brokeId = (g: Pick<Goal, 'id'>, why: string): string => `broke:${g.id}:${why}`;
const turnId = (g: Pick<Goal, 'id'>, on?: string): string => `turn:${on ?? g.id}`;

/** What the check found on one group in one pass. */
export interface Carried {
  /** What the pass did and why, one line each: the work's log. */
  readonly log: string[];
  /** The same lines in the three parts a woken turn tells. */
  readonly parts: Parts;
  /** What is new for the person, one line for each thing. An item in `ask` has its line with no question yet: the pass asks it, then names it. */
  readonly lines: readonly NewsLine[];
  /** What waits on the person now, each by what it is. */
  readonly ids: readonly string[];
  /** Whether the conversation that started it hears the log. */
  readonly speaks: boolean;
  readonly start: Goal[];
  readonly restart: Goal[];
  /** Items whose run went quiet, each with the event that said so. */
  readonly nudge: { readonly goal: Goal; readonly position: string }[];
  /** Items a run let go of with nobody on them, each with the event: the check looks at them again once `NUDGE_MINUTES` pass. */
  readonly look: { readonly goal: Goal; readonly position: string }[];
  /** Items that stopped `TRIES` times in this pass: each is asked of the person, on the item. */
  readonly ask: readonly Goal[];
  /** Items the person let go, in answer to that question: each loses its go. */
  readonly drop: readonly Goal[];
  /** Whose move each open item is, by id; none where only what it waits on moves it, so the one fold of who moves next says. */
  readonly moves: ReadonlyMap<string, GoMove | null>;
  /** The limit a full fuse holds each item behind, by id. */
  readonly held: ReadonlyMap<string, Limit>;
  /** Each item's stops, by id. */
  readonly tries: ReadonlyMap<string, number>;
  /** Each line the pass said about one item, by id. */
  readonly about: ReadonlyMap<string, string[]>;
  readonly done: boolean;
  /** The work stopped moving: every open item waits, on work nobody moves, and nothing is asked. Each line is an item and what holds it. */
  readonly stalled?: readonly string[];
}

/**
 * Works out what one group needs from the events that touch it. `machine`
 * is the host the hub starts an item on for work on its person's machine;
 * with none, the conversation that started it opens the worker. `said` is
 * what the last wake told its person waits on them: each thing by its id,
 * and by its words when that wake kept no ids. One thing wakes the
 * conversation once, however its words change after.
 */
export function workOut(group: Group, goals: readonly Goal[], events: readonly Pick<PassEvent, 'item_id' | 'data' | 'position'>[], ranOut: ReadonlySet<string> = new Set(), machine?: string, said: ReadonlySet<string> = new Set()): Carried {
  const byId = new Map(goals.map((g) => [g.id, g]));
  const partOf = new Map(goals.flatMap((g) => g.parts.map((x) => [x.id, { part: x, goal: g }] as const)));
  const news: string[] = [];
  const parts = { shipped: [] as string[], next: [] as string[], waits: [] as string[] };
  const about = new Map<string, string[]>();
  // Each line goes to the log in the order it happened, and to the part of the wake it belongs in; a line about an item says where that item stands.
  const told = new Set<string>();
  const say = (part: keyof Parts, line: string, of?: Pick<Goal, 'id'>): void => {
    news.push(line);
    parts[part].push(line);
    if (of) {
      told.add(of.id);
      about.set(of.id, [...(about.get(of.id) ?? []), line]);
    }
  };
  const lines: NewsLine[] = [];
  /** One line for each thing: an item that shipped with a part of it still says each, and one said twice in a pass says it once. */
  const show = (l: NewsLine): void => {
    if (!lines.some((x) => x.what === l.what && x.key === l.key && x.question === l.question)) lines.push(l);
  };
  const shipped = (x: Pick<Goal, 'key' | 'title'>, of?: Pick<Goal, 'title'>): void => show({ what: 'shipped', key: x.key, title: x.title, ...(of ? { says: `Part of ${of.title}` } : {}) });
  const asking = (x: Pick<Goal, 'key' | 'title'>, q: OpenQuestion): void => show({ what: q.step ? 'needs' : 'asks', key: x.key, title: x.title, question: q.id });
  /** A question is news once, while it is open: one the last wake told of, or answered before this pass, is none. */
  const fresh = (x: Pick<Goal, 'questions'>, id: string): OpenQuestion | undefined => (said.has(id) ? undefined : x.questions.find((q) => q.id === id));
  // One of the four events the conversation that started it hears of (VAN-5041 point 15): an item shipped, a run stopped for good, a question waits, the work is done.
  let heard = false;
  const stopped = new Map<string, Goal>();
  const quiet = new Map<string, { goal: Goal; position: string }>();
  // An item held again, by its run come back or another, is not stopped; one its person paused is theirs to start again.
  const down = (g: Goal): boolean => !closed(g) && !g.busy && !g.paused;
  const letGo = new Map<string, { goal: Goal; position: string }>();
  const tries = new Map(goals.flatMap((g) => (g.go.tries ? [[g.id, g.go.tries] as const] : [])));
  // What the person answered on an item that stopped twice: one starts it again, the other drops it.
  const drop = new Map<string, Goal>();
  const retry = new Map<string, Goal>();
  for (const e of events) {
    const d = e.data;
    // A part that ships is the item moving, and news the conversation hears, said once as an item is.
    const pt = partOf.get(e.item_id);
    if (pt && d.type === 'moved' && d.class === 'done' && !pt.part.doneStates.includes(d.from)) {
      say('shipped', `${named(pt.part)}, a part of ${pt.goal.key}, is done.`, pt.goal);
      shipped(pt.part, pt.goal);
      heard = true;
    }
    // A question on a part waits on the person as one on the item does.
    const partAsks = pt && d.type === 'asked' ? fresh(pt.part, d.id) : undefined;
    if (pt && d.type === 'asked' && partAsks) {
      asking(pt.part, partAsks);
      say('waits', `${named(pt.part)}, a part of ${pt.goal.key}, asks you: ${d.text}`, pt.part);
      heard = true;
    }
    // A run on a part that lets go, with nobody left on the item, leaves it to the check.
    if (pt && (d.type === 'released' || d.type === 'run-ended') && down(pt.goal)) letGo.set(pt.goal.id, { goal: pt.goal, position: e.position });
    const g = byId.get(e.item_id);
    if (!g) continue;
    // An item says it is done once: a move from one done state to another, reported to shipped, is no news.
    if (d.type === 'moved' && d.class === 'done' && !g.doneStates.includes(d.from)) {
      say('shipped', `${named(g)} is done.`, g);
      shipped(g);
      heard = true;
      tries.delete(g.id);
    } else if (d.type === 'moved' && d.class === 'parked') {
      say('next', `${named(g)} was dropped.`, g);
      tries.delete(g.id);
    } else if (d.type === 'answered' && (tries.get(g.id) ?? 0) >= TRIES && (d.answer === TRY_AGAIN || d.answer === LET_GO)) {
      tries.delete(g.id);
      if (d.answer === LET_GO && !closed(g)) drop.set(g.id, g);
      else if (down(g)) retry.set(g.id, g);
    } else if (d.type === 'asked') {
      const q = fresh(g, d.id);
      if (!q) continue;
      say('waits', `${named(g)} asks you: ${d.text}`, g);
      asking(g, q);
      heard = true;
    } else if (d.type === 'released' && d.how === 'lost' && down(g)) quiet.set(g.id, { goal: g, position: e.position });
    else if (d.type === 'released' && d.how && STOPPED_CLAIM.has(d.how) && down(g)) stopped.set(g.id, g);
    else if (d.type === 'run-ended' && STOPPED_RUN.has(d.outcome) && down(g)) stopped.set(g.id, g);
    else if ((d.type === 'released' || d.type === 'run-ended') && down(g)) letGo.set(g.id, { goal: g, position: e.position });
  }
  // A nudge that ran out with its item still down is a stop.
  for (const id of ranOut) {
    const g = byId.get(id);
    if (g && down(g)) stopped.set(g.id, g);
  }
  // A builder that stopped where someone else moves the item next ended its part: it asked its person, it waits on a thing the hub sees, or only proof is left. One the check started again since is under way.
  for (const g of [...stopped.values()]) if (g.asked || g.waits || g.resumes || g.ordered || onProof(g)) stopped.delete(g.id);
  // An item that gained something since its last start counts its stops from none.
  for (const g of goals) if (!g.asked && !g.starts && !stopped.has(g.id)) tries.delete(g.id);
  for (const id of stopped.keys()) quiet.delete(id);
  for (const id of [...stopped.keys(), ...quiet.keys()]) letGo.delete(id);
  const look = [...letGo.values()];
  const nudge = [...quiet.values()];
  for (const n of nudge) say('next', `The run on ${named(n.goal)} went quiet. It is nudged, and starts again in ${NUDGE_MINUTES} minutes unless it comes back.`, n.goal);
  const none = { lines, ids: [], start: [], restart: [], nudge: [], look: [], ask: [], moves: new Map(), held: new Map(), tries, about };
  // An item its person let go loses its go in this pass: nothing starts on it.
  const open = goals.filter((g) => !closed(g) && !drop.has(g.id));
  for (const g of drop.values()) say('next', `You let ${named(g)} go, so nothing starts it.`, g);
  // A running plan stays open while it runs: work that joins it starts (VAN-3211).
  if (!open.length && group.carries) return { ...none, log: news, parts, speaks: news.length > 0, drop: [...drop.values()], done: false };
  if (!open.length && drop.size) return { ...none, log: news, parts, speaks: false, drop: [...drop.values()], done: false };
  // Work that was done before this pass was told then: proof that reaches a done item later is no news.
  if (!open.length && !news.length) return { ...none, log: news, parts, speaks: false, drop: [], done: true };
  if (!open.length) {
    say('shipped', group.within ? `Every item of ${group.within} is done.` : 'Every item you started is done.');
    const last = lines.findLastIndex((l) => l.what === 'shipped');
    if (group.within && last >= 0) lines[last] = { ...lines[last]!, says: 'The last item of your plan' };
    return { ...none, log: news, parts, speaks: true, drop: [], done: true };
  }
  // Where the hub starts an item: the template its go names, or the person's machine; none when only the conversation that started it can. A plan's work may run on more than one.
  const whereOf = (g: Goal): string | undefined => (seatOf(g.go) === MACHINE ? machine : seatOf(g.go));
  const restart: Goal[] = [];
  // An item a fuse holds starts nothing: the hub starts it once the fuse lets go (VAN-3200).
  const holding: Goal[] = [];
  // With no machine to start on, a run on a person's machine starts again only through the conversation that started it, which must hear of it.
  const waking: Goal[] = [];
  const ask: Goal[] = [];
  const again = (g: Goal, lead: string): void => {
    const where = whereOf(g);
    if (g.fused) {
      holding.push(g);
      say('next', `${lead}. ${g.fused}.`, g);
    } else if (where === undefined) {
      waking.push(g);
      say('waits', `${lead}. Wake the session that held it, or open a new worker on it.`, g);
    } else {
      restart.push(g);
      say('next', `${lead}, so it starts again on ${where}.`, g);
    }
  };
  const give = (g: Goal, n: number): void => {
    ask.push(g);
    heard = true;
    if (g.spent !== undefined) {
      show({ what: 'stopped', key: g.key, title: g.title, says: spentAll(g.spent) });
      say('waits', `${named(g)} spent the $${g.spent} you gave it, and is not done. It waits on you: say to try it again with the same once more, or let it go.`, g);
      return;
    }
    show({ what: 'stopped', key: g.key, title: g.title, says: stoppedTimes(n) });
    say('waits', `${named(g)} stopped ${n} times with nothing gained. It waits on you: look at it, then say to try again or let it go.`, g);
  };
  for (const g of stopped.values()) {
    if (drop.has(g.id)) continue;
    // Each start the hub made since the work last gained something is a try; with no machine to start on, the conversation makes them, and the stops are counted.
    const made = whereOf(g) === undefined ? (tries.get(g.id) ?? 0) + 1 : Math.max(1, g.starts);
    // One that spent its budget goes to its person at once: only they give it more.
    const n = g.spent === undefined ? made : Math.max(TRIES, made);
    tries.set(g.id, n);
    if (n >= TRIES) give(g, n);
    else again(g, `The run on ${named(g)} stopped`);
  }
  for (const g of retry.values()) if (!stopped.has(g.id)) again(g, `You said to try ${named(g)} again`);
  // An item that waits moves only as what it waits on moves, read from the one fold (ORC-4026), whoever holds it: the session on it is its waiter.
  const working = open.filter((g) => !g.paused && !stopped.has(g.id) && !quiet.has(g.id) && (g.waits ? g.stands.some((x) => x.working) : started(g)));
  // Items take their turns in their program's lineup, so a move on the roadmap steers the work (VAN-5055).
  const ready = inOneOrder(open.filter((g) => !g.paused && !started(g) && !g.waits && !g.asked && !g.broke && !onProof(g) && !retry.has(g.id) && !stopped.has(g.id)), (g) => g.place);
  // One the hub started `TRIES` times with nothing gained, however each start ended, goes to its person; so does one that spent its budget.
  const spent = new Set(ready.filter((g) => g.spent !== undefined || (whereOf(g) !== undefined && g.starts >= TRIES)).map((g) => g.id));
  for (const g of ready) {
    if (!spent.has(g.id)) continue;
    const n = Math.max(TRIES, g.starts);
    tries.set(g.id, n);
    give(g, n);
  }
  // Every free item starts (VAN-3211 point 10). Only the two fuses hold a start: an item that stopped holds itself and no other.
  const start = ready.filter((g) => !g.fused && !spent.has(g.id));
  for (const g of ready.filter((x) => x.fused && !spent.has(x.id))) {
    holding.push(g);
    say('next', `${named(g)} is free to start. ${g.fused}.`, g);
  }
  for (const g of start) {
    const lead = g.lapsed ? `Nobody works on ${named(g)} since its last run let go, so it starts again` : `${named(g)} starts`;
    const where = whereOf(g);
    say('next', where === undefined ? `${lead}. Open a worker on it on this machine.` : `${lead} on ${where}.`, g);
  }
  // Every open item the pass said nothing of says where it stands: who moves it, or who moves each item it waits on. What is its person's to move is known by `id`, and shows as `show`.
  interface Placed {
    readonly whose: 'yours' | 'under-way' | 'others';
    readonly line: string;
    readonly of: string;
    readonly news?: readonly { readonly id: string; readonly line: NewsLine }[];
  }
  const placed: Placed[] = [];
  const asksOf = (x: Pick<Goal, 'key' | 'title' | 'questions'>): Placed['news'] => x.questions.map((q) => ({ id: q.id, line: { what: q.step ? 'needs' : 'asks', key: x.key, title: x.title, question: q.id } }));
  const starting = new Set([...start, ...restart].map((g) => g.key));
  for (const g of open) {
    for (const x of g.parts) if (x.asked && !told.has(x.id)) placed.push({ whose: 'yours', of: g.id, line: `${named(x)}, a part of ${g.key}, waits on you: its page has the card.`, news: asksOf(x)! });
    // A question the pass said something beside, and nobody was ever told of, is said too.
    if (told.has(g.id) && !g.questions.some((q) => !said.has(q.id) && !lines.some((l) => l.question === q.id))) continue;
    if (g.asked) placed.push({ whose: 'yours', of: g.id, line: `${named(g)} waits on you: its page has the card.`, news: asksOf(g)! });
    else if (g.paused) placed.push({ whose: 'under-way', of: g.id, line: `${named(g)} is paused, and starts when you start it.` });
    else if (g.broke && !working.includes(g)) placed.push({ whose: 'yours', of: g.id, line: failedLine(g, g.broke), news: [{ id: brokeId(g, g.broke), line: { what: 'stopped', key: g.key, title: g.title, says: couldNotStart(g.broke) } }] });
    else if (!working.includes(g) && !g.waits && !onProof(g)) placed.push({ whose: 'under-way', of: g.id, line: `${named(g)} waits its turn.` });
    else if (!g.stands.length) placed.push({ whose: 'others', of: g.id, line: `${named(g)} waits on work outside it.` });
    else
      for (const s of g.stands) {
        // An item this pass starts is under way, whoever moved it before.
        if (!s.self && starting.has(s.key)) placed.push({ whose: 'under-way', of: g.id, line: `${named(g)} waits on ${s.link}, which starts now.` });
        else placed.push({ whose: s.mine ? 'yours' : s.working || s.hub ? 'under-way' : 'others', of: g.id, line: `${named(g)} ${s.self ? s.said.self : `waits on ${s.link}, ${s.said.item}`}.`, ...(s.mine ? { news: [{ id: s.self ? turnId(g) : turnId(g, s.key), line: { what: 'needs', key: s.key, title: s.title, says: YOURS } }] } : {}) });
      }
  }
  const theirsNow = ask.length > 0 || open.some((g) => g.asked) || placed.some((x) => x.whose === 'yours');
  const moving = working.length + start.length + restart.length + waking.length + nudge.length > 0;
  // With nothing under it moving, the work is its person's (VAN-5041 point 8), so what holds it is theirs to see.
  const waitsForYes = open.filter((g) => g.limit === 'right');
  const stuck = !theirsNow && !moving && !holding.length && !waitsForYes.length;
  // The log says where items stand only when nothing new happened, so a change of whose move it is reads with its why.
  const nothingNew = !news.length;
  for (const x of placed) {
    parts[x.whose === 'yours' || (x.whose === 'others' && stuck) ? 'waits' : 'next'].push(x.line);
    if (nothingNew) news.push(x.line);
  }
  // While an item is open, Next says what it waits for, never that nothing starts.
  if (!parts.next.length) parts.next.push(`No new item starts until ${open.map(named).join(' and ')} ${open.length > 1 ? 'ship' : 'ships'}.`);
  // Whose move each item is: its person's while it asks or waits on them, a run's or the machine's while it is under way, a fuse's while one holds it, the hub's while only proof moves it.
  const runs = new Set([...working, ...start, ...restart, ...nudge.map((n) => n.goal)].map((g) => g.id));
  const theirs = new Set([...ask, ...waking].map((g) => g.id).concat(placed.filter((x) => x.whose === 'yours').map((x) => x.of)));
  const fusedIds = new Set(holding.map((g) => g.id));
  const moves = new Map<string, GoMove | null>(
    open.map((g) => [g.id, theirs.has(g.id) || g.asked ? 'person' : runs.has(g.id) ? (seatOf(g.go) === MACHINE ? 'machine' : 'run') : fusedIds.has(g.id) ? 'held' : onProof(g) ? 'proof' : null]),
  );
  // A step that is its person's, which the last wake did not say, is news they hear, as a question is; what others move is never theirs to hear.
  for (const x of placed) {
    if (x.whose !== 'yours' || said.has(x.line)) continue;
    for (const n of x.news ?? []) {
      if (said.has(n.id)) continue;
      show(n.line);
      heard = true;
    }
  }
  const ids = [...new Set([...open.flatMap((g) => [...g.questions, ...g.parts.flatMap((x) => x.questions)].map((q) => q.id)), ...placed.flatMap((x) => (x.whose === 'yours' ? (x.news ?? []).map((n) => n.id) : []))])];
  // The conversation hears only of the four events, and of a worker on its own machine only it can open or wake.
  const speaks = heard || waking.length > 0 || start.some((g) => whereOf(g) === undefined);
  const stalled = stuck && open.every((g) => g.waits) && !open.every(onProof) ? open.map((g) => `${g.key}>${g.stands.map((s) => s.key).sort().join(',')}`) : undefined;
  // An item that waits for a yes is held while it waits on other work too, so the yes can come before it is needed.
  const held = new Map([...holding, ...waitsForYes].flatMap((g) => (g.limit ? [[g.id, g.limit] as const] : [])));
  return { log: news, parts, lines, ids, speaks, start, restart, nudge, look, ask, drop: [...drop.values()], moves, held, tries, about, done: false, ...(stalled ? { stalled } : {}) };
}
