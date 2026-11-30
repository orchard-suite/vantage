/**
 * Facts the hub works out about an item and never stores (VAN-3071), the
 * way it works out overdue and due soon (VAN-3025). Each is a filter, a
 * chip, and an outline part, and each reads only what the item and its
 * kind already hold, so no event sets one and none can go stale.
 *
 * - backlog: approved and not started (it stands in a state an approval
 *   leads to), with no horizon and no milestone it works toward.
 * - stale: open, with no event for the kind's `stale_days`.
 * - blocked: open, with a waits-on link to an item that is not done or
 *   parked, or to a ticket in another tracker that is not closed.
 */
import type { KindDef } from './kinds.ts';
import { TICKET_NOT_CLOSED } from './tickets.ts';

export const FACTS = ['backlog', 'stale', 'blocked'] as const;
export type Fact = (typeof FACTS)[number];

/** Whether a word names a fact. */
export const isFact = (v: string): v is Fact => (FACTS as readonly string[]).includes(v);

/** The states of a kind its backlog is read in: not started, and reached by an approval. */
export function backlogStates(def: Pick<KindDef, 'states' | 'moves'>): string[] {
  return def.states.filter((s) => s.class === 'not-started' && def.moves.some((m) => m.to === s.id && m.approval)).map((s) => s.id);
}

/** The facts a kind's items can have: backlog when an approval leads to a state not started, stale when the kind sets its days, and blocked always. */
export function factsOf(def: Pick<KindDef, 'states' | 'moves' | 'staleDays'>): Fact[] {
  return FACTS.filter((f) => (f === 'backlog' ? backlogStates(def).length > 0 : f === 'stale' ? def.staleDays !== undefined : true));
}

const OPEN = "i.class not in ('done', 'parked')";

/** The condition a list of items (aliased `i`, its kind `k`) adds to hold only the items with a fact. */
export function factWhere(fact: Fact): string {
  switch (fact) {
    case 'backlog':
      return `(i.class = 'not-started' and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mv where mv ->> 'to' = i.state and coalesce((mv ->> 'approval')::boolean, false)) and not (i.labels ? 'horizon') and not exists (select 1 from item_links tw where tw.item_id = i.id and tw.rel = 'toward'))`;
    case 'stale':
      return `(${OPEN} and k.definition ? 'staleDays' and i.updated_at < now() - make_interval(days => (k.definition ->> 'staleDays')::int))`;
    case 'blocked':
      return `(${OPEN} and exists (select 1 from item_links l where l.item_id = i.id and l.rel = 'waits-on' and ((l.target like 'ticket:%' and ${TICKET_NOT_CLOSED}) or exists (select 1 from items w where w.id = l.target and w.class not in ('done', 'parked')))))`;
  }
}

/** A fact as a person says it. */
export const FACT_TEXT: Readonly<Record<Fact, string>> = { backlog: 'Backlog', stale: 'Stale', blocked: 'Blocked' };

/** What a fact means for a kind, in one line, for an outline or a refusal. */
export function factMeaning(def: Pick<KindDef, 'states' | 'moves' | 'staleDays'>, fact: Fact): string {
  switch (fact) {
    case 'backlog':
      return `in ${backlogStates(def).join(' or ')} with no horizon and no milestone`;
    case 'stale':
      return `open with no event for ${def.staleDays} days`;
    case 'blocked':
      return 'open and waiting on an item or a ticket that is not closed';
  }
}
