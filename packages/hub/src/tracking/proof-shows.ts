/**
 * A kind whose proof only shows (VAN-3170). A commit, a branch, a release,
 * and a deployment are linked to its items and shown beside them, and
 * people move the items. Every move its lifecycle gives to proof is
 * therefore open to people while the kind shows, so whatever reads a
 * kind's moves (the gate, the queue, the forecast, the facts) reads it as
 * the hand work it is, with no rule of its own. The moves as drawn are
 * kept beside them: turning moving on is one word in the kind's file, and
 * gives proof its moves back. Proof from before that day moves nothing.
 */
import type { KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';
import type { KindMove } from './steps.ts';
import type { LifecycleMove, LifecycleState, ProofAct } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';

/** Whether a kind's proof only shows beside its items. */
export const showsProof = (def: Pick<KindDef, 'proof'>): boolean => def.proof === 'shows';

/** A kind's moves as its lifecycle draws them, whether its proof moves or shows. */
export const drawnMoves = (def: Pick<KindDef, 'moves' | 'drawn'>): readonly KindMove[] => def.drawn ?? def.moves;

/** A move people make while the kind shows: proof is out of who makes it, and anyone who writes the space is in where proof was alone. */
function openToPeople(m: KindMove): KindMove {
  const who = m.who ?? [];
  const rest = who.filter((w) => w !== 'proof');
  const open = who.includes('proof') ? { ...m, who: rest.length ? rest : ['author'] } : m;
  return m.step === 'check' ? { ...open, shown: true } : open;
}

/** A kind with its proof only shown: every proof move is people's, and the moves as drawn are kept where they differ. */
export function byPeople(def: KindDef): KindDef {
  const differs = def.moves.some((m) => m.step === 'check' || (m.who ?? []).includes('proof'));
  return { ...def, proof: 'shows', ...(differs ? { moves: def.moves.map(openToPeople), drawn: def.moves } : {}) };
}

/** A kind with what its proof does set: it only shows, or it makes the moves its lifecycle gives it. */
export function withProof(def: KindDef, act: ProofAct): KindDef {
  if (act === 'shows') return byPeople(def);
  const { proof: _proof, drawn: _drawn, ...rest } = def;
  return { ...rest, moves: drawnMoves(def) };
}

/** A kind as its file draws it: what an edit of its lifecycle starts from, and what one kind is compared with another by. */
export const asDrawn = <D extends Pick<KindDef, 'moves' | 'drawn'>>(def: D): D => ({ ...def, moves: drawnMoves(def) });

/** States and moves as they are entered on this kind: where its proof only shows, people make every move, and a stage's evidence puts nothing there. */
export function asEntered(def: Pick<KindDef, 'proof'>, drawn: { readonly states: readonly LifecycleState[]; readonly moves: readonly LifecycleMove[] }): { readonly states: readonly LifecycleState[]; readonly moves: readonly LifecycleMove[] } {
  if (!showsProof(def)) return drawn;
  return { states: drawn.states.map(({ evidence: _evidence, ...s }) => s), moves: drawn.moves.map(openToPeople) };
}

/**
 * A kind's new definition with the time moving was turned on (VAN-3170
 * point 6): now, when the kind showed until this save; as it was, while it
 * goes on moving; and none once it shows.
 */
export function sinceMoving(before: KindDef | undefined, after: KindDef, now: Date = new Date()): KindDef {
  if (!before || showsProof(after)) return after;
  const since = showsProof(before) ? now.toISOString() : before.movesSince;
  return since ? { ...after, movesSince: since } : after;
}

/** Whether the kind took or gave up moving on proof between two definitions. */
export const proofChanged = (before: Pick<KindDef, 'proof'>, after: Pick<KindDef, 'proof'>): boolean => before.proof !== after.proof;

/** The events that say something happened to the work itself: new proof, a person's move, or someone on it. */
const HAPPENED = ['linked', 'moved', 'ticked', 'changed', 'claimed', 'held', 'released', 'checked', 'switched', 'ran'];

/**
 * Whether proof leaves an item where it stands because all that is known
 * of it is from before its kind began to move on proof (VAN-3170 point 6).
 */
export async function beforeMoving(tx: Db, def: Pick<KindDef, 'movesSince'>, s: Pick<ItemState, 'id'>, proofAt: string | null): Promise<boolean> {
  if (!def.movesSince || (proofAt && proofAt > def.movesSince)) return false;
  return !(await maybe(tx, 'select 1 as x from item_events where item_id = $1 and at > $2 and type = any($3::text[]) limit 1', [s.id, def.movesSince, HAPPENED]));
}
