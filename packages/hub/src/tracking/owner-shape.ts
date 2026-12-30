/**
 * Who answers for an item, whom it is handed to, and how it was discarded,
 * as its state keeps them.
 */

/** Why, when, and by whom an item was discarded (VAN-3109), and the item id that replaced it when one was named. */
export interface Discarded { readonly at: string; readonly by: string; readonly note: string; readonly to?: string }

/** Who answers for an item: a person by id, or a team by id. */
export interface Owner {
  readonly kind: 'user' | 'team';
  readonly id: string;
}

/**
 * An item handed to agents (VAN-3024): with no agent named, any agent
 * acting for its owner, or for the person named, who may start builders in
 * its space and does not own it; with one, that agent alone, and the person
 * it acts for. `by` is the person who delegated it.
 */
export interface Delegation {
  readonly agentId: string | null;
  readonly userId: string | null;
  readonly by: string;
}
