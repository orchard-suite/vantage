/** Who answers for an item, who it is handed to, and the scope it serves, as the events a write makes of them. */
import { agentWorker, type EventData, type ItemState } from './state.ts';

/**
 * The events a change to who answers for an item, who it is delegated to, and its scope makes; a new owner ends the old owner's delegation.
 * A write that only hands open work to the agent it is delegated to already, whose run took it and holds it no longer, is a new hand-over (`again`): its runtime hears of the item once more.
 */
export function ownership(s: ItemState, owner: ItemState['owner'] | undefined, scope: string | null | undefined, delegation: ItemState['delegate'] | undefined, again = false): { events: { id: string; data: EventData }[]; what: string[] } {
  const events: { id: string; data: EventData }[] = [];
  const what: string[] = [];
  const same = <T,>(a: T, b: T): boolean => JSON.stringify(a) === JSON.stringify(b);
  if (owner !== undefined && !same(owner, s.owner)) {
    events.push({ id: s.id, data: { type: 'assigned', owner } });
    what.push('owner');
  }
  const next = delegation !== undefined ? delegation : owner !== undefined && !same(owner, s.owner) ? null : s.delegate;
  // An owner's `delegate: false` holds it back from their agents (VAN-3129), even with nothing delegated.
  const hold = delegation === null && !s.heldBack;
  if ((!same(next, s.delegate) && !(next && s.delegate && next.agentId === s.delegate.agentId && next.userId === s.delegate.userId)) || hold) {
    events.push({ id: s.id, data: { type: 'delegated', to: next, ...(hold ? { held: true as const } : {}) } });
    what.push(next ? 'delegated' : hold ? 'held back from agents' : 'delegation taken back');
  } else if (again && delegation?.agentId && s.delegate?.agentId === delegation.agentId && !s.claim && s.class !== 'done' && s.class !== 'parked' && s.workedBy.includes(agentWorker(delegation.agentId))) {
    events.push({ id: s.id, data: { type: 'delegated', to: delegation } });
    what.push('handed to the same agent again: its run stopped, and nobody holds it');
  }
  if (scope !== undefined && scope !== s.scope) {
    events.push({ id: s.id, data: { type: 'scoped', scope } });
    what.push('scope');
  }
  return { events, what };
}
