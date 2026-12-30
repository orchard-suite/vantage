/**
 * The moves a tracker's workflow allows, as the moves of the mirror kind's
 * lifecycle (VAN-3052, VAN-3175). A transition is a move between the states
 * of the statuses it leaves and enters; one that leaves any status is a move
 * from each of its workflow's other states. Two ways between the same two
 * states are one move, for whoever either lets through. A kind whose ticket
 * types follow several workflows takes the moves of each. Where every move
 * is open to any member the lifecycle is free, as a base's is. Every who the
 * tracker names, and every rule a move does not carry, is a line the
 * mirror's setup says. What a transition asks for and sets goes with its move
 * (`mirror-asks.ts`).
 */
import type { SetupRule, SetupTransition, SetupWorkflow, TrackerSetup } from '@vantage/connectors';
import type { LifecycleMove, LifecycleState } from '@vantage/model';
import type { KindDef } from '../tracking/kinds.ts';
import { asksAny, carried, joined, type Asks, type AskTerms } from './mirror-asks.ts';
import { drawnMoves } from '../tracking/proof-shows.ts';
import { hubWho, mappedWho, teamOfRole, trackerWho, type SpaceTeam } from './mirror-who.ts';

export type KindRoles = Readonly<Record<string, readonly string[]>>;

/** One workflow whose moves a kind took: what became of each who and rule, and whether every move came over just as the tracker has it. */
export interface FlowRead {
  readonly name: string;
  readonly whole: boolean;
  readonly lines: readonly string[];
}

/** A kind's moves as its tracker has them: the moves drawn and the roles they name, or neither where every move is open to any member. */
export interface ReadMoves {
  readonly moves?: readonly LifecycleMove[];
  readonly roles?: KindRoles;
  readonly lines: readonly string[];
  readonly flows: readonly FlowRead[];
  /** Why the tracker's moves are not known; then nothing is drawn from them. */
  readonly unread?: string;
}

/** The label a move takes when only the hub has a word for it. */
const PLAIN = 'move';

const PART_WORDS: Readonly<Record<SetupRule['part'], string>> = { condition: 'a condition', validator: 'a check', action: 'an action', trigger: 'a trigger', screen: 'a form' };

/** The names once each, the first few and how many more. */
function namesOf(names: readonly string[], most = 8): string {
  const all = [...new Set(names)];
  return all.length > most ? `${all.slice(0, most).join(', ')}, and ${all.length - most} more` : all.join(', ');
}

/** One line for each who a workflow names and each rule it holds that no move carries, with the moves it is on. */
function readOf(w: SetupWorkflow, drawn: readonly SetupTransition[], teams: readonly SpaceTeam[], terms: AskTerms): FlowRead {
  let near = false;
  const who = new Map<string, string[]>();
  const rules = new Map<string, string[]>();
  const add = (to: Map<string, string[]>, key: string, move: string): void => void to.set(key, [...(to.get(key) ?? []), move]);
  for (const t of drawn) {
    if (t.who?.length) {
      const m = mappedWho(t.who, teams);
      near ||= m.notes.length > 0;
      add(who, `the tracker lets ${trackerWho(t.who)}; here it is ${hubWho(m)}${m.notes.length ? ` (${m.notes.join('; ')})` : ''}`, t.name);
    }
    for (const r of carried(t.rules, terms).left) add(rules, `${PART_WORDS[r.part]} that does not come across${r.some ? ' whole' : ''}: ${r.says}`, t.name);
  }
  // What a new ticket needs is the kind's to ask (`newNeeds`); any other rule on making one has no place here.
  const made = (w.creates ?? []).filter((r) => r.does?.is !== 'needs').map((r) => `as an item is made: ${PART_WORDS[r.part]} that does not come across: ${r.says}`);
  const line = (on: Map<string, string[]>): string[] => [...on].map(([says, moves]) => `${new Set(moves).size === 1 ? 'move' : 'moves'} ${namesOf(moves)}: ${says}`);
  return { name: w.name, whole: !near && !rules.size && !made.length, lines: [...line(who), ...line(rules), ...made] };
}

/** The ticket types of a kind's tickets that the statuses name. */
export const typesOf = (setup: TrackerSetup, isOf: (type: string) => boolean): string[] => [...new Set(setup.statuses.flatMap((s) => s.types))].filter(isOf);

/**
 * The moves the tracker allows between the states of a kind's workflow.
 * `isOf` says whether a ticket type's tickets are of this kind.
 */
export function movesOf(setup: TrackerSetup, isOf: (type: string) => boolean, states: readonly LifecycleState[], stateOf: ReadonlyMap<string, string>, teams: readonly SpaceTeam[], terms: AskTerms): ReadMoves {
  const types = typesOf(setup, isOf);
  const flows = (setup.workflows ?? []).filter((w) => w.types.some((t) => types.includes(t)));
  const missed = types.filter((t) => !flows.some((w) => w.types.includes(t)));
  if (!flows.length || missed.length) return { lines: [], flows: [], unread: `${setup.workflows_unread ?? 'its connector did not say them'}${flows.length ? ` (${missed.join(', ')})` : ''}` };
  const pairs = new Map<string, { labels: string[]; who: Set<string>; ways: { byRule: boolean; asks: Asks; flow: string }[] }>();
  const roles: Record<string, readonly string[]> = {};
  const lines: string[] = [];
  const reads: FlowRead[] = [];
  const lost = new Map<string, Set<string>>();
  for (const w of flows) {
    const inFlow = setup.statuses.filter((s) => s.types.some((t) => w.types.includes(t))).map((s) => s.id);
    const drawn: SetupTransition[] = [];
    for (const t of w.transitions) {
      const to = stateOf.get(t.to);
      const from = [...new Set((t.from ?? inFlow).flatMap((id) => stateOf.get(id) ?? []))].filter((id) => id !== to);
      if (!to || !from.length) continue;
      drawn.push(t);
      const m = mappedWho(t.who, teams);
      const way = { byRule: m.who.every((r) => r === 'rule'), asks: carried(t.rules, terms).asks, flow: w.name };
      for (const f of from) {
        const key = `${f}>${to}`;
        const had = pairs.get(key) ?? { labels: [], who: new Set<string>(), ways: [] };
        if (!had.labels.includes(t.name)) had.labels.push(t.name);
        for (const r of m.who) had.who.add(r);
        had.ways.push(way);
        pairs.set(key, had);
      }
      Object.assign(roles, m.roles);
    }
    const read = readOf(w, drawn, teams, terms);
    reads.push(read);
    lines.push(...read.lines.map((l) => `workflow ${w.name}, ${l}`));
  }
  if (flows.length > 1) lines.push(`${flows.map((w) => `${w.types.join(', ')} follow ${w.name}`).join('; ')}: one kind holds them, so it draws the moves of each`);
  const moves = states.flatMap((a) =>
    states.flatMap((b): LifecycleMove[] => {
      const p = pairs.get(`${a.id}>${b.id}`);
      if (!p) return [];
      const who = p.who.has('author') ? ['author'] : p.who.size > 1 ? [...p.who].filter((r) => r !== 'rule') : [...p.who];
      // A way only a rule takes says nothing of what a person's way asks.
      const ways = p.ways.some((w) => !w.byRule) ? p.ways.filter((w) => !w.byRule) : p.ways;
      const { asks, less } = joined(ways.map((w) => w.asks));
      const said = `moves ${p.labels.join(', ')} go between the same two states, so they are one move: what only one of them needs or sets does not come across`;
      if (less && !lines.includes(said)) lines.push(said);
      if (less) for (const w of ways) lost.set(w.flow, (lost.get(w.flow) ?? new Set()).add(said));
      return [{ from: a.id, to: b.id, label: p.labels.join(' or ').slice(0, 200), who, ...asks }];
    }),
  );
  const open = moves.length === states.length * (states.length - 1) && moves.every((m) => m.who?.[0] === 'author' && !asksAny(m));
  // A workflow that lost a rule to a move it shares did not come over whole.
  const flowsRead = reads.map((r) => (lost.has(r.name) ? { ...r, whole: false, lines: [...r.lines, ...lost.get(r.name)!] } : r));
  if (open) return { lines, flows: flowsRead };
  const named = new Set(moves.flatMap((m) => m.who ?? []));
  return { moves, roles: Object.fromEntries(Object.entries(roles).filter(([r]) => named.has(r))), lines, flows: flowsRead };
}

/**
 * The moves a kind drew from its tracker on an earlier run, for a run that
 * could not read them, over the states it draws now; undefined while it has
 * none. A state new since then is joined to every other, so no item is stuck
 * in it.
 */
export function keptMoves(def: Pick<KindDef, 'free' | 'states' | 'moves' | 'drawn' | 'roles'>, drawsWorkflow: boolean, states: readonly LifecycleState[]): Pick<ReadMoves, 'moves' | 'roles'> | undefined {
  if (!drawsWorkflow || def.free) return undefined;
  const now = new Set(states.map((s) => s.id));
  const had = new Set(def.states.map((s) => s.id));
  const kept = drawnMoves(def).filter((m) => now.has(m.from) && now.has(m.to));
  const joined = states.flatMap((a) => states.filter((b) => a.id !== b.id && !(had.has(a.id) && had.has(b.id))).map((b): LifecycleMove => ({ from: a.id, to: b.id, label: PLAIN, who: ['author'] })));
  return { moves: [...kept, ...joined], roles: mirrorRoles(def.roles) };
}

/** The roles of a kind a mirror wrote for its moves. */
export const mirrorRoles = (roles: KindRoles): KindRoles => Object.fromEntries(Object.entries(roles).filter(([role, who]) => teamOfRole(role, who) !== undefined));

/** What two lifecycles' moves are compared by: where each goes, its label, who makes it, and what it asks for and sets, whatever order they are drawn in. */
export const moveMarks = (moves: readonly LifecycleMove[]): string[] =>
  moves.map((m) => JSON.stringify([m.from, m.to, m.label ?? '', [...(m.who ?? ['author'])].sort(), ...(asksAny(m) ? [[...(m.needs ?? [])].sort(), m.form ?? [], Object.entries(m.set ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)), m.owner ?? null] : [])])).sort();
