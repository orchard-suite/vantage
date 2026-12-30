/**
 * What a kind changes from its base's lifecycle (VAN-3179 point 3). The
 * kind's file names only the difference (`kind.changes`), and the hub lays
 * it over the base as the base is now, each time either is saved. So a
 * state the base renames, and a move it gains, reach a kind that changed
 * something else. `applyChanges` lays a difference over a base;
 * `changesFrom` works out the smallest one, which is what the flow editor
 * and the trackers' mirrors write.
 */
import { MOVE_ACTORS, type KindChanges, type LifecycleMove, type LifecycleState, type MoveChange, type StateChange } from '@vantage/model';
import { badRequest } from '../http.ts';

/** A lifecycle as a kind enforces it, or as one is meant to be: `moves` may hold a free lifecycle's own moves, which are never compared. */
export interface Lifecycle {
  readonly states: readonly LifecycleState[];
  readonly moves: readonly LifecycleMove[];
  /** The moves as drawn, where a kind whose proof only shows has opened them to people (VAN-3170): what a difference is laid over and worked out from. */
  readonly drawn?: readonly LifecycleMove[] | undefined;
  readonly free?: boolean | undefined;
  readonly binding?: boolean | undefined;
}

const isActor = (w: string): boolean => (MOVE_ACTORS as readonly string[]).includes(w);

/**
 * A move with the people and agents its who names laid into the marks the
 * gate reads (VAN-3063): people alone is `people: true`, agents alone is
 * `agents: true`, and who keeps only proof and the roles that narrow it,
 * author when it names none.
 */
export function layActors(m: LifecycleMove): LifecycleMove {
  const who = m.who ?? [];
  if (!who.some(isActor)) return m;
  const people = who.includes('people');
  const agents = who.includes('agents');
  const kept = who.filter((w) => !isActor(w));
  const roles = kept.some((w) => w !== 'proof') ? kept : [...kept, 'author'];
  return { ...m, who: roles, ...(people && !agents ? { people: true } : {}), ...(agents && !people ? { agents: true as const } : {}) };
}

/**
 * A free lifecycle's moves (VAN-3154): the ones it draws, then a free move
 * for every pair of states it draws none for, by anyone who writes the
 * space, with no note. A move drawn by name keeps its own rule.
 */
export function withFree(states: readonly LifecycleState[], drawn: readonly LifecycleMove[]): LifecycleMove[] {
  const free = states.flatMap((a) => states.filter((b) => b.id !== a.id && !drawn.some((m) => m.from === a.id && m.to === b.id)).map((b): LifecycleMove => ({ from: a.id, to: b.id, label: 'move', who: ['author'], free: true })));
  return [...drawn, ...free];
}

const pairOf = (m: { readonly from: string; readonly to: string }): string => `${m.from}>${m.to}`;
const drawnOf = (l: Pick<Lifecycle, 'moves' | 'drawn'>): LifecycleMove[] => (l.drawn ?? l.moves).filter((m) => !m.free);

/** The names a difference leaves out that the base does not draw: a typo when the kind is saved, and nothing at all once the base itself drops one. */
export function unknownLeftOut(changes: KindChanges, base: Lifecycle): string[] {
  const states = (changes.leave_out?.states ?? []).filter((id) => !base.states.some((s) => s.id === id));
  const moves = (changes.leave_out?.moves ?? []).filter((m) => !drawnOf(base).some((b) => pairOf(b) === pairOf(m)));
  return [...states.map((id) => `state ${id}`), ...moves.map((m) => `the move from ${m.from} to ${m.to}`)];
}

/** `was` with each value the change names in its place, and each it names null taken off. */
function patched<T extends object>(was: T, change: object): T {
  const out: Record<string, unknown> = Object.fromEntries(Object.entries(was));
  for (const [k, v] of Object.entries(change)) {
    if (v === null) delete out[k];
    else if (v !== undefined) out[k] = v;
  }
  return out as T;
}

/**
 * The base's lifecycle with a kind's changes laid over it. Throws a 400,
 * naming the kind and the change, when a change no longer fits the base:
 * it changes a state the base does not draw, or joins one.
 */
export function applyChanges(name: string, changes: KindChanges, base: Lifecycle): { states: LifecycleState[]; moves: LifecycleMove[]; free: boolean; binding: boolean } {
  const refuse = (what: string): never => {
    throw badRequest(`kind ${name} ${what} (guide#change-a-bases-steps)`);
  };
  const outStates = new Set(changes.leave_out?.states ?? []);
  const states = base.states.filter((s) => !outStates.has(s.id));
  const seen = new Set<string>();
  for (const change of changes.states ?? []) {
    if (seen.has(change.id)) refuse(`changes state ${change.id} twice; name it once`);
    seen.add(change.id);
    const { after, before, ...own } = change;
    const at = states.findIndex((s) => s.id === change.id);
    if (at < 0 && (own.text === undefined || own.class === undefined)) refuse(`changes state ${change.id}, which its base does not draw${outStates.has(change.id) ? ' for it, since it leaves that state out' : ''}; its base's states: ${base.states.map((s) => s.id).join(', ')}. A state of its own needs text and class`);
    const next = patched(states[at] ?? ({ id: change.id } as LifecycleState), own);
    if (after === undefined && before === undefined) {
      if (at >= 0) states[at] = next;
      else states.push(next);
      continue;
    }
    if (at >= 0) states.splice(at, 1);
    const anchor = states.findIndex((s) => s.id === (after ?? before));
    if (anchor < 0) refuse(`places state ${change.id} ${after !== undefined ? 'after' : 'before'} ${after ?? before}, which it does not draw; its states: ${states.map((s) => s.id).join(', ')}`);
    states.splice(after !== undefined ? anchor + 1 : anchor, 0, next);
  }
  if (!states.length) refuse('leaves out every state of its base');
  const drawn = (id: string): boolean => states.some((s) => s.id === id);
  const outMoves = new Set((changes.leave_out?.moves ?? []).map(pairOf));
  const moves = drawnOf(base).filter((m) => drawn(m.from) && drawn(m.to) && !outMoves.has(pairOf(m)));
  const theirs = new Set(moves.map(pairOf));
  for (const change of changes.moves ?? []) {
    for (const end of [change.from, change.to]) if (!drawn(end)) refuse(`draws a move from ${change.from} to ${change.to}, and it does not draw ${end}; its states: ${states.map((s) => s.id).join(', ')}`);
    if (change.from === change.to) refuse(`draws a move from ${change.from} to itself, which changes nothing`);
    const pair = pairOf(change);
    if (!theirs.has(pair)) {
      moves.push(layActors(patched({ from: change.from, to: change.to } as LifecycleMove, change)));
      continue;
    }
    const same = moves.flatMap((m, i) => (pairOf(m) === pair ? [i] : []));
    if (same.length > 1 || (changes.moves ?? []).filter((m) => pairOf(m) === pair).length > 1) refuse(`changes the move from ${change.from} to ${change.to}, and there is more than one; name the move under leave_out and draw each of yours whole`);
    const { people, agents, ...was } = moves[same[0]!]!;
    // Who makes a move is named whole, so naming it clears the marks the base's own who set; a move kept for people where a label says so stays that.
    const marks = change.who ? (typeof people === 'object' ? { people } : {}) : { ...(people !== undefined ? { people } : {}), ...(agents ? { agents } : {}) };
    moves[same[0]!] = layActors(patched({ ...was, ...marks }, change));
  }
  const rests = states.filter((s) => s.rest);
  const asides = states.filter((s) => s.aside);
  if (rests.length > 1 || rests.some((s) => s.class !== 'in-progress')) refuse(`rests in ${rests.map((s) => s.id).join(' and ')}; one state rests, and it is in-progress`);
  if (asides.length > 1 || asides.some((s) => s.class !== 'not-started')) refuse(`sets work aside in ${asides.map((s) => s.id).join(' and ')}; one state is aside, and it is not-started`);
  const free = changes.free ?? !!base.free;
  return { states, moves: free ? withFree(states, moves) : moves, free, binding: !!(base.binding || changes.binding) };
}

/** JSON with every object's keys in order, so two values that say the same compare equal. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  return JSON.stringify(v);
}

/** Who makes a move, as a file names it: its roles, with people or agents where it is for one of them alone. */
const whoOf = (m: LifecycleMove): string[] => {
  const laid = layActors(m);
  const roles = laid.who ?? ['author'];
  return [...new Set([...roles, ...(laid.people === true ? ['people'] : []), ...(laid.agents ? ['agents'] : [])])];
};

const STATE_PROPS = ['text', 'class', 'page', 'job', 'sprout', 'guide', 'evidence', 'optional', 'limit', 'rest', 'aside', 'description'] as const;
const MOVE_PROPS = ['label', 'who', 'needs', 'approval', 'self_approve', 'people', 'independent', 'job', 'step', 'form', 'set', 'owner'] as const;
/** Flags where false says what leaving it out says. */
const FLAGS: ReadonlySet<string> = new Set(['optional', 'rest', 'aside', 'approval', 'independent']);

/** A state's or a move's own values, in the one form every way of writing them shares. */
function stateValues(s: LifecycleState): Record<string, unknown> {
  return Object.fromEntries(STATE_PROPS.flatMap((k) => (s[k] === undefined || (FLAGS.has(k) && !s[k]) || (k === 'evidence' && !s.evidence?.length) ? [] : [[k, s[k]]])));
}
function moveValues(m: LifecycleMove): Record<string, unknown> {
  const all: Record<string, unknown> = { ...m, who: whoOf(m), needs: m.needs?.length ? [...new Set(m.needs)] : undefined, people: typeof m.people === 'object' ? m.people : undefined };
  return Object.fromEntries(MOVE_PROPS.flatMap((k) => (all[k] === undefined || (FLAGS.has(k) && !all[k]) ? [] : [[k, all[k]]])));
}

/** Whether two values say the same; the order of who and needs says nothing. */
const same = (a: unknown, b: unknown, set: boolean): boolean => (set && Array.isArray(a) && Array.isArray(b) ? canonical([...a].sort()) === canonical([...b].sort()) : canonical(a) === canonical(b));

/** The values of `now` that `was` lacks or says otherwise, and null for each it holds no more. */
function differs(props: readonly string[], was: Record<string, unknown>, now: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(props.flatMap((k) => (same(was[k], now[k], k === 'who' || k === 'needs') ? [] : [[k, now[k] ?? null]])));
}

/** What makes two lifecycles the same to an item: the states in order, each move by where it goes, and whether they are free and binding. */
export function lifecycleKey(l: Lifecycle): string {
  const moves = drawnOf(l).map((m) => {
    const v = moveValues(m);
    return canonical({ ...v, from: m.from, to: m.to, who: [...(v['who'] as string[])].sort(), needs: v['needs'] ? [...(v['needs'] as string[])].sort() : undefined });
  });
  return canonical({ states: l.states.map((s) => ({ id: s.id, ...stateValues(s) })), moves: moves.sort(), free: !!l.free, binding: !!l.binding });
}

/** The longest run of `want` that `have` already draws in that order: the states nobody has to place. */
function inOrder(have: readonly string[], want: readonly string[]): Set<string> {
  const len = Array.from({ length: have.length + 1 }, () => new Array<number>(want.length + 1).fill(0));
  for (let i = have.length - 1; i >= 0; i--) for (let j = want.length - 1; j >= 0; j--) len[i]![j] = have[i] === want[j] ? len[i + 1]![j + 1]! + 1 : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
  const out = new Set<string>();
  for (let i = 0, j = 0; i < have.length && j < want.length; ) {
    if (have[i] === want[j]) {
      out.add(have[i]!);
      i++;
      j++;
    } else if (len[i + 1]![j]! >= len[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/** The smallest changes that make the base's lifecycle this one; undefined when they are the same. */
export function changesFrom(base: Lifecycle, want: Lifecycle): KindChanges | undefined {
  if (lifecycleKey(base) === lifecycleKey({ ...want, binding: want.binding || base.binding })) return undefined;
  const theirs = new Map(base.states.map((s) => [s.id, s]));
  const ids = want.states.map((s) => s.id);
  const placed = inOrder(base.states.map((s) => s.id).filter((id) => ids.includes(id)), ids);
  const states: StateChange[] = [];
  want.states.forEach((s, i) => {
    const was = theirs.get(s.id);
    const change = was ? differs(STATE_PROPS, stateValues(was), stateValues(s)) : stateValues(s);
    const next = ids.find((id) => placed.has(id));
    const at = placed.has(s.id) ? {} : i > 0 ? { after: ids[i - 1]! } : next ? { before: next } : {};
    if (!was || Object.keys(change).length || Object.keys(at).length) states.push({ id: s.id, ...change, ...at } as StateChange);
  });
  const left = base.states.filter((s) => !ids.includes(s.id)).map((s) => s.id);
  const byPair = (moves: readonly LifecycleMove[]): Map<string, LifecycleMove[]> => {
    const out = new Map<string, LifecycleMove[]>();
    for (const m of moves) out.set(pairOf(m), [...(out.get(pairOf(m)) ?? []), m]);
    return out;
  };
  const had = byPair(drawnOf(base).filter((m) => ids.includes(m.from) && ids.includes(m.to)));
  const draws = byPair(drawnOf(want));
  const moves: MoveChange[] = [];
  const gone: { from: string; to: string }[] = [];
  const whole = (m: LifecycleMove): MoveChange => ({ from: m.from, to: m.to, ...moveValues(m) }) as MoveChange;
  for (const [pair, was] of had) {
    const now = draws.get(pair) ?? [];
    if (was.length === 1 && now.length === 1) {
      const change = differs(MOVE_PROPS, moveValues(was[0]!), moveValues(now[0]!));
      if (Object.keys(change).length) moves.push({ from: was[0]!.from, to: was[0]!.to, ...change } as MoveChange);
    } else if (lifecycleKey({ states: [], moves: was }) !== lifecycleKey({ states: [], moves: now })) {
      gone.push({ from: was[0]!.from, to: was[0]!.to });
      moves.push(...now.map(whole));
    }
  }
  for (const [pair, now] of draws) if (!had.has(pair)) moves.push(...now.map(whole));
  const changes: KindChanges = {
    ...(states.length ? { states } : {}),
    ...(moves.length ? { moves } : {}),
    ...(left.length || gone.length ? { leave_out: { ...(left.length ? { states: left } : {}), ...(gone.length ? { moves: gone } : {}) } } : {}),
    ...(!!want.free !== !!base.free ? { free: !!want.free } : {}),
    ...(want.binding && !base.binding ? { binding: true as const } : {}),
  };
  // What a writer saves is read back before it is written: a difference that would lay as anything else is never saved.
  if (lifecycleKey(applyChanges('this kind', changes, base)) !== lifecycleKey({ ...want, binding: want.binding || base.binding })) throw new Error('the changes from its base do not lay back as the same lifecycle');
  return changes;
}
