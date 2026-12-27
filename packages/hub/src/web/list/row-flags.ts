/**
 * What a list row says an item is, and what it is already part of
 * (VAN-3211), from its facts (tracking/row-facts.ts): a type chip after its
 * key, one flag at the end of its title, and an epic's open parts under
 * its title. A flag shows only where it would change what a person does
 * with the item: an epic joins a plan only through its parts, an item in a
 * plan leaves it to join another, and someone may be on it now.
 */
import type { RowFact } from '../../tracking/row-facts.ts';
import type { ListRow, RowFlag } from './model.ts';

/** The words each busy fact reads as. */
const BUSY: Readonly<Record<NonNullable<RowFact['busy']>, string>> = { agent: 'An agent is on it', person: 'Someone is on it', go: 'Started, the hub carries it' };

/** The one flag a row carries: an epic first, then a plan it sits in, then someone on it. */
export function flagOf(f: RowFact): RowFlag | undefined {
  if (f.epic) return { kind: 'epic', text: 'Holds parts, not plannable', title: 'An epic joins a plan only through its parts' };
  if (f.plan) return { kind: 'planned', text: `In ${f.plan.title}, ${f.plan.place} of ${f.plan.of}`, title: `${f.plan.key} (${f.plan.title}), ${f.plan.state}. Putting it in another plan takes it out of this one` };
  if (f.busy) return { kind: 'busy', text: BUSY[f.busy] };
  return undefined;
}

/** A row with its type, its flag, an epic's parts line, and what the Plan menu asks about it. */
export function withFacts(r: ListRow, f: RowFact | undefined): ListRow {
  if (!f) return r;
  const flag = flagOf(f);
  const fit = { ...(f.epic ? { epic: f.epic } : {}), ...(f.plan ? { plan: f.plan } : {}), ...(f.never ? { never: f.never } : {}) };
  return {
    ...r,
    type: f.type,
    ...(flag ? { flag } : {}),
    ...(f.epic?.all ? { note: `${f.epic.open} of ${f.epic.all} ${f.epic.all === 1 ? 'part' : 'parts'} open` } : {}),
    ...(Object.keys(fit).length ? { fit } : {}),
  };
}
