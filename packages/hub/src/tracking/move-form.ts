/**
 * What a kind says a move asks for and sets (VAN-3175 point 5), read from
 * the kind alone: the fields its form shows, the words for what it sets,
 * and the check that a kind's moves name only what the kind has. Laying
 * those values on an item is move-fields.ts.
 */
import type { KindLabel, LifecycleMove } from '@vantage/model';
import { badRequest } from '../http.ts';
import { CONFIDENCE_LABELS } from './goal-owner.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { checkLabels } from './label-check.ts';

/** The fields a form may ask a person for, by the words a need and a form share. */
const askable = (n: string): boolean => n === 'note' || n === 'owner' || n === 'scope' || n.startsWith('label:');

/** The fields a move asks for, in order: its form's, then each it needs that its form leaves out. A need any one of several meets asks for the first. */
export function asked(move: Pick<LifecycleMove, 'form'>, needs: readonly string[] | undefined): string[] {
  return [...new Set([...(move.form ?? []), ...(needs ?? []).flatMap((n) => n.split('|').filter(askable).slice(0, 1))])];
}

/** Whether a move asks for more than a note: a field its form shows, or a need the item may lack. */
export const asksFields = (o: { readonly form?: readonly string[]; readonly needs: readonly string[] }): boolean => (o.form ?? []).some((f) => f !== 'note') || o.needs.some((n) => !n.split('|').includes('note'));

/** What a move sets, as a line says it: `sets severity to high, clears blocked and gives it to whoever asked for it`. */
export function setsWords(m: Pick<LifecycleMove, 'set' | 'owner'>): string {
  const labels = Object.entries(m.set ?? {}).map(([k, v]) => (v === null ? `clears ${k}` : `sets ${k} to ${v}`));
  const owner = m.owner === undefined ? [] : [m.owner === 'none' ? 'takes its owner off' : `gives it to ${m.owner === 'asker' ? 'whoever asked for it' : 'whoever makes the move'}`];
  const all = [...labels, ...owner];
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all.join('');
}

const at = (m: LifecycleMove): string => `the move from ${m.from} to ${m.to}`;

/** Holds a kind's moves to its own labels: a form names fields it has, and what a move sets is a value the label takes. Answers the moves with each value as the hub keeps it (a size as its band). */
export function checkMoveFields(def: KindDef): readonly LifecycleMove[] {
  const labels = new Map<string, KindLabel>(def.labels.map((l) => [l.name, l]));
  return def.moves.map((m) => {
    for (const f of m.form ?? []) if (f.startsWith('label:') && !labels.has(f.slice(6))) throw badRequest(`${at(m)} shows label ${f.slice(6)} on its form, which kind ${def.name} does not have`);
    if (!m.set) return m;
    try {
      const set = checkLabels(def, m.set);
      const own = rootOf(def) === 'goal' ? Object.keys(set).find((k) => k === 'current' || k === 'attested' || k === 'reads' || CONFIDENCE_LABELS.some((c) => c === k)) : undefined;
      if (own) throw badRequest(`a goal's ${own} is its owner's word or a measure's, never a move's`);
      return { ...m, set };
    } catch (err) {
      throw badRequest(`${at(m)} sets a label it cannot: ${(err as Error).message}`);
    }
  });
}
