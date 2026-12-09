/**
 * A kind's own gates (VAN-3152): a move toward done that only a person may
 * make, drawn with no step, so no space setting reaches it. A kind keeps
 * such a gate, and says it out loud: both outlines name each one, and a
 * save of a kind that draws one in a space that checks by proof warns.
 */
import type { Db } from '../db/db.ts';
import { classOf, type KindDef, type KindRow } from './kinds.ts';
import { levelOf, stepsIn } from './steps.ts';

/** One gate: the move, where it goes, and who may make it. */
export interface PersonGate {
  readonly label: string;
  readonly from: string;
  readonly to: string;
  readonly who: readonly string[];
}

/** The moves of a kind that only a person makes on the way on, with no step: an approval, a review by someone who did not work it, or a move for people only. A move back, a reopen out of done, or a move that parks is no gate. */
export function personGates(def: KindDef): PersonGate[] {
  return def.moves
    .filter((m) => !m.step && (m.approval || m.independent || m.people) && classOf(def, m.from) !== 'done' && classOf(def, m.to) !== 'not-started' && classOf(def, m.to) !== 'parked')
    .map((m) => ({ label: m.label ?? `to ${m.to}`, from: m.from, to: m.to, who: (m.who ?? []).filter((w) => w !== 'holder' && w !== 'proof') }));
}

/** A gate in one line: `approve (review → done), by author or owner`. */
export const gateText = (g: PersonGate): string => `${g.label} (${g.from} → ${g.to}), by ${g.who.length ? g.who.join(' or ') : 'a person'}`;

/** The gates of a kind in one line, or nothing when it draws none. */
export function gatesLine(def: KindDef): string | undefined {
  const gates = personGates(def);
  return gates.length ? `its own gates, which no space setting reaches: ${gates.map(gateText).join('; ')}` : undefined;
}

/** The gates of its own a kind draws, each in a line, when its space checks by proof; none in a space that asks an agent or a person to check. */
export async function gatesAtProof(db: Db, kind: Pick<KindRow, 'workspace_id' | 'definition'>): Promise<string[]> {
  const gates = personGates(kind.definition);
  if (!gates.length) return [];
  if (levelOf('check', kind.definition.steps, (await stepsIn(db, [kind.workspace_id])).get(kind.workspace_id)) !== 'proof') return [];
  return gates.map(gateText);
}
