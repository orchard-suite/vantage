/**
 * What a move does with an item's own fields (VAN-3175 point 5): the ones
 * its form shows, the values that go with it, and the ones the move itself
 * sets. The store lays a move's own values on right after the move, in the
 * same transaction, so a person, an agent, a rule, and the hub on its proof
 * all leave the item as the kind says. What a move needs is judged at the
 * gate (gate.ts), over the item with the values sent laid on it.
 */
import type { LifecycleMove } from '@vantage/model';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { checkDates } from './dates.ts';
import { requireAuthor, type Found } from './access.ts';
import { checkLabels, goalLabels } from './labels.ts';
import { asked } from './move-form.ts';
import { laid } from './move-sets.ts';
import { checkScope, ownerOf } from './owner.ts';
import type { EventData, ItemState, LabelValue, Owner } from './state.ts';

/** The values a move carries, as a caller sends them: named as a put names them. */
export interface MoveValues {
  readonly labels?: Readonly<Record<string, unknown>> | undefined;
  readonly owner?: string | null | undefined;
  readonly scope?: string | null | undefined;
}

/** Those values checked against the kind and the organization. */
export interface Fill {
  readonly labels: Readonly<Record<string, LabelValue | null>>;
  readonly owner?: Owner | null;
  readonly scope?: string | null;
}

/** Checks the values a move carries as a put checks them; undefined when it carries none. */
export async function readFill(ctx: AppContext, p: Principal, f: Found, v: MoveValues): Promise<Fill | undefined> {
  const def = f.kind.definition;
  const labels = checkLabels(def, v.labels ?? {});
  goalLabels(def, f.item.key, labels);
  const owner = v.owner === undefined ? undefined : v.owner === null ? null : await ownerOf(ctx.db, p, v.owner);
  const scope = v.scope === undefined ? undefined : v.scope === null ? null : await checkScope(ctx.db, p.orgId, v.scope);
  if (!Object.keys(labels).length && owner === undefined && scope === undefined) return undefined;
  return { labels, ...(owner !== undefined ? { owner } : {}), ...(scope !== undefined ? { scope } : {}) };
}

/** An item with a move's values laid on it, which its needs are judged over. */
export function filled(s: ItemState, fill: Fill | undefined): ItemState {
  if (!fill) return s;
  const labels = Object.fromEntries(Object.entries({ ...s.labels, ...fill.labels }).filter((e): e is [string, LabelValue] => e[1] !== null));
  return { ...s, labels, ...(fill.owner !== undefined ? { owner: fill.owner } : {}), ...(fill.scope !== undefined ? { scope: fill.scope } : {}) };
}

/** Lets a move carry these values: one it asks for goes with whoever may make the move, and any other is a change only an author of the space makes. */
export function requireFill(f: Found, s: ItemState, move: LifecycleMove, fill: Fill): void {
  const asks = new Set(asked(move, (move.needs ?? []).flatMap((n) => n.split('|'))));
  const names = [...Object.keys(fill.labels).map((k) => `label:${k}`), ...(fill.owner !== undefined ? ['owner'] : []), ...(fill.scope !== undefined ? ['scope'] : [])];
  if (names.some((n) => !asks.has(n))) requireAuthor(f);
  checkDates(f.kind.definition, filled(s, fill).labels);
}

/** The events a move's sent values make, before the move itself. */
export const fillEvents = (s: ItemState, fill: Fill | undefined): ReturnType<typeof laid> => (fill ? laid(s, fill) : { events: [], what: [] });
