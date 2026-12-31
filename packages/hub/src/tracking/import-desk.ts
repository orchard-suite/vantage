/**
 * A help desk's tickets become a space's requests (VAN-3155 point 18).
 * Three things hold for them and for no other ticket: a closed one is a
 * request its asker already has an answer to, each comment is for the team
 * or for the asker, and the asker of one still open goes on following it.
 */
import type { Ticket } from '@vantage/connectors';
import { classOf, rootOf, stateOf, type KindDef } from './kinds.ts';
import { askersOf } from './asker-shape.ts';
import type { Audience } from './audience.ts';
import type { EventData, ItemState } from './state.ts';
import { addUnmapped, type Unmapped } from './import-map.ts';

/** Whether anyone's word may bring an item of the kind to the state, so an import may put a closed ticket there; one only proof reaches is never an import's to claim. */
export const doneByWord = (def: KindDef, state: string): boolean => def.moves.some((m) => m.to === state && (m.who ?? ['author']).some((w) => w !== 'proof'));

/** Where a closed ticket lands on a kind: on a request, the done state in place of an open state or none; a state that ends it another way (declined, a duplicate) stands, and so does every state on any other kind. */
export function closedState(def: KindDef | undefined, state: string | undefined): string | undefined {
  if (!def || rootOf(def) !== 'request') return state;
  const cls = state === undefined ? undefined : classOf(def, state);
  // A state the kind does not have is the mapping's mistake, and is answered as one.
  if (state !== undefined && !stateOf(def, state)) return state;
  return cls === 'done' || cls === 'parked' ? state : def.states.find((s) => s.class === 'done')?.id;
}

/** What a dry run calls the comments of a tracker that does not say who may read them. */
export const UNKNOWN_READERS = 'comments kept for the team (the tracker does not say who reads them)';

/** Who a comment is for on a request; one whose readers are not known is the team's, counted by its ticket. */
export function commentAudience(def: KindDef, t: Pick<Ticket, 'key'>, c: Ticket['comments'][number], u: Unmapped): Audience | undefined {
  if (rootOf(def) !== 'request') return undefined;
  if (c.audience === undefined) addUnmapped(u, UNKNOWN_READERS, t.key);
  return c.audience ?? 'team';
}

/** Whether a request comes in open, so its asker watches it from then on. */
export const followed = (def: KindDef, state: string): boolean => rootOf(def) === 'request' && ['not-started', 'in-progress'].includes(classOf(def, state) ?? '');

/** What the people who follow a ticket are on its item: on a request each asks for it too, as everyone copied on its mail does, and may read it, and hears of it while it is open; on any other item they watch it. */
export function followersOf(def: KindDef, state: string, followers: readonly string[], before?: Pick<ItemState, 'askerId' | 'askers' | 'watchers'>): EventData[] {
  const request = rootOf(def) === 'request';
  const had = new Set(before ? (request ? askersOf(before) : before.watchers) : []);
  return followers.filter((u) => !had.has(u)).map((userId): EventData => (request ? { type: 'joined', userId, how: 'added', ...(followed(def, state) ? {} : { quiet: true as const }) } : { type: 'watched', userId, asked: true }));
}
