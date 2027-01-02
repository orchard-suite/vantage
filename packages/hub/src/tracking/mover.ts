/**
 * Who moves next on an open thing (ORC-4026): one fold, read by the
 * item's next turn, a started item's move, a Desk card's other end, and the
 * catalog row. It reads what the turn already worked out and what the item
 * holds, and stores nothing; a new kind of mover is a value it returns,
 * never a column.
 *
 * A mover is one of four, with the time it took the thing:
 *
 * - run: an agent run works it now, by its claim or as a runtime reported.
 * - machine: a person's machine runs it, for work they started that runs there.
 * - person: a person moves next: to answer, approve, check, start, or do it.
 * - queue: a queue moves it on: the agents acting for its owner, a team,
 *   or the hub itself (proof, a job, a wait on another thing or a day).
 *
 * Nobody is never a mover. It is a fault with a name, counted by space,
 * and the check that carries started work mends or raises it.
 */
import type { Principal } from '../auth/principal.ts';
import type { ItemState, Owner } from './state.ts';
import { working } from './run-shape.ts';
import { questionMoving } from './question-shape.ts';
import type { Turn } from './turn.ts';
import type { GoMove } from './go.ts';

export const MOVERS = ['run', 'machine', 'person', 'queue'] as const;
export type MoverKind = (typeof MOVERS)[number];

/**
 * Why nobody moves an open thing:
 * - orphan: its work shipped and nothing names what is left (VAN-3129).
 * - unowned: it waits on its owner, and it has none.
 */
export const FAULTS = ['orphan', 'unowned'] as const;
export type Fault = (typeof FAULTS)[number];

/** The queue of the hub itself: proof, a job, or a wait on another thing or a day moves the thing on. */
export const HUB_QUEUE = 'hub';
/** The queue of the service desk of the item's own space: its people take the next one (VAN-5108). */
export const DESK_QUEUE = 'desk';

/** Who moves next and since when: `who` is a run id, a person id, or a queue (`hub`, `desk`, `agents:<person id>`, `team:<team id>`). */
export interface Moving {
  readonly kind: MoverKind;
  readonly who: string;
  readonly since: string;
}

/** Nobody moves it: a fault with its name, since the turn that left it so. */
export interface Nobody {
  readonly kind: 'nobody';
  readonly fault: Fault;
  readonly since: string;
}

export type Mover = Moving | Nobody;

/** What the fold reads beyond the turn: when the live claim was made, and for a started item, the move its check keeps (VAN-3211, VAN-5049) and when it took it. */
export interface MoverInput {
  readonly item: ItemState;
  readonly turn: Omit<Turn, 'mover'>;
  /** The claim holds now; when it was made. */
  readonly claimedAt?: string | undefined;
  readonly go?: { readonly move: GoMove; readonly at: string } | undefined;
}

/** A person or a team as a mover: a team moves as its queue; nobody when there is none. */
function ownerMover(o: Owner | null, since: string): Mover {
  if (!o) return { kind: 'nobody', fault: 'unowned', since };
  return o.kind === 'team' ? { kind: 'queue', who: `team:${o.id}`, since } : { kind: 'person', who: o.id, since };
}

/** The agents acting for its owner, as a queue: a team's own queue for a team's item; nobody when it has no owner. */
function agentsMover(o: Owner | null, since: string): Mover {
  if (!o) return { kind: 'nobody', fault: 'unowned', since };
  return { kind: 'queue', who: o.kind === 'team' ? `team:${o.id}` : `agents:${o.id}`, since };
}

/** Who works the item now: the run or person its live claim names, when the claim holds, or a run a runtime reports working; none when nobody does. */
export function workerOf(item: Pick<ItemState, 'claim' | 'live'>, claimedAt: string | undefined): Moving | undefined {
  const c = item.claim;
  if (c && claimedAt !== undefined) return c.agentId ? { kind: 'run', who: c.run, since: claimedAt } : { kind: 'person', who: c.userId, since: claimedAt };
  if (working(item.live)) return { kind: 'run', who: item.live.run, since: item.live.startedAt };
  return undefined;
}

/** The one fold: who moves the item next, from its turn and what it holds. */
export function moverOf(m: MoverInput): Mover {
  const { item, turn } = m;
  const since = turn.person?.as === 'answerer' ? (questionMoving(item)?.at ?? item.stateSince) : item.stateSince;
  // A started item's move is kept by the check that carries it; a question on it is still its person's first,
  // and a person's move a standing rule refused waits as the rule says (ask-rules.ts).
  if (m.go && item.go && turn.person?.as !== 'answerer' && !(m.go.move === 'person' && turn.ruled)) {
    const at = m.go.at;
    if (m.go.move === 'person') return { kind: 'person', who: item.go.by, since: at };
    if (m.go.move === 'proof' || m.go.move === 'held') return { kind: 'queue', who: HUB_QUEUE, since: at };
    if (m.go.move === 'machine') return { kind: 'machine', who: item.go.by, since: at };
    return { kind: 'run', who: item.go.seat ?? 'machine', since: at };
  }
  switch (turn.whose) {
    case 'person':
    case 'owner':
      return ownerMover(turn.person?.who ?? (turn.whose === 'owner' ? item.owner : null), since);
    case 'holder':
      return workerOf(item, m.claimedAt) ?? (item.holders[0] ? { kind: 'person', who: item.holders[0], since } : ownerMover(item.owner, since));
    case 'agents':
      return workerOf(item, m.claimedAt) ?? (turn.job && !item.owner ? { kind: 'queue', who: HUB_QUEUE, since } : agentsMover(item.owner, since));
    case 'waits':
    case 'proof':
      return { kind: 'queue', who: HUB_QUEUE, since };
    case 'desk':
      return { kind: 'queue', who: DESK_QUEUE, since };
    case 'orphan':
      return { kind: 'nobody', fault: 'orphan', since };
  }
}

/** Whether the mover is the reader: them by name, or a team of theirs as its queue. */
export function movesReader(m: Mover, p: Pick<Principal, 'userId' | 'teamIds'>): boolean {
  if (m.kind === 'person') return m.who === p.userId;
  return m.kind === 'queue' && m.who.startsWith('team:') && p.teamIds.includes(m.who.slice('team:'.length));
}

/** A mover in a few words, for a card or a log. */
export function moverText(m: Mover): string {
  if (m.kind === 'nobody') return m.fault === 'orphan' ? 'nobody: its work shipped and nothing says what is left' : 'nobody: it waits on its owner and has none';
  if (m.kind === 'queue') return m.who === HUB_QUEUE ? 'the hub' : m.who === DESK_QUEUE ? 'its service desk' : m.who.startsWith('agents:') ? 'the agents acting for its owner' : 'its team';
  return m.kind === 'run' ? 'a run' : m.kind === 'machine' ? "its person's machine" : 'a person';
}
