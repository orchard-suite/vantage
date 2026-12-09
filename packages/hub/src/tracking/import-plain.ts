/**
 * A plain import (VAN-3154): tickets brought with no mapping of their
 * states land on the base for people's work, each tracker state placed on
 * the state of that base that says the same thing. A state it cannot place
 * is answered as unmapped, as any mapping's is. A tracker's project that
 * keeps its own workflow brings a mapping and cuts over with it (VAN-3076).
 */
import type { Ticket } from '@vantage/connectors';
import type { Mapping } from './import-map.ts';
import { onPeopleWork, type KindRow } from './kinds.ts';

/** A tracker's word for a state, to the state of the base for people's work it means; any other word is matched to a state's own name. */
const SAME: Readonly<Record<string, string>> = {
  open: 'todo',
  new: 'todo',
  selected: 'todo',
  'selected for development': 'todo',
  started: 'in-progress',
  doing: 'in-progress',
  'in development': 'in-progress',
  review: 'review',
  'code review': 'review',
  closed: 'done',
  resolved: 'done',
  complete: 'done',
  completed: 'done',
  fixed: 'done',
  cancelled: 'canceled',
  "won't do": 'canceled',
  "won't fix": 'canceled',
  duplicate: 'canceled',
  declined: 'canceled',
  rejected: 'canceled',
};

const plain = (s: string): string => s.toLowerCase().replace(/[-_\s]+/g, ' ').trim();

/** The state a tracker's state lands on, or undefined when nothing says the same. */
export function sameState(kind: Pick<KindRow, 'definition'>, from: string): string | undefined {
  const word = plain(from);
  const byName = kind.definition.states.find((s) => plain(s.id) === word || plain(s.text) === word);
  if (byName) return byName.id;
  const same = SAME[word];
  return same !== undefined && kind.definition.states.some((s) => s.id === same) ? same : undefined;
}

/** The mapping with every state it leaves unplaced for a kind on the base for people's work placed by its words; a kind on any other base keeps the mapping as it is. */
export function plainStates(m: Mapping, kind: KindRow | undefined, tickets: readonly Ticket[]): Mapping {
  if (!kind || !onPeopleWork(kind.definition)) return m;
  const own = { ...(m.states[kind.address] ?? {}) };
  for (const t of tickets) {
    const v = t.fields[m.state];
    const from = v?.type === 'choice' ? v.values[0] : undefined;
    if (from === undefined || from in own) continue;
    const to = sameState(kind, from);
    if (to !== undefined) own[from] = to;
  }
  return { ...m, states: { ...m.states, [kind.address]: own } };
}
