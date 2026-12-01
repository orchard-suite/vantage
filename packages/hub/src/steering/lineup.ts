/**
 * Placing one item in a scope's lineup (VAN-3086): what a drag on a lineup
 * roadmap sends. It changes the lineup through the one write of `steering`,
 * so the same people may make it and the same checks hold. A drop beside an
 * item not yet lined up lines that one up too, at the end of the lineup.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { badRequest } from '../http.ts';
import { changeSteering, steeringDoc, type SteeringChange } from './text.ts';

/** Where an item goes in a lineup, or `out` of it. */
export type LineupPlace = 'first' | 'last' | 'out' | { readonly before: string } | { readonly after: string };

/** The lineup with `key` at its new place. */
export function placed(lineup: readonly string[], key: string, place: LineupPlace): string[] {
  const self = key.trim().toUpperCase();
  const out = lineup.filter((k) => k !== self);
  if (place === 'out') return out;
  if (place === 'first') return [self, ...out];
  if (place === 'last') return [...out, self];
  const ref = ('before' in place ? place.before : place.after).trim().toUpperCase();
  if (ref === self) throw badRequest(`${self} cannot be placed beside itself`);
  if (!out.includes(ref)) out.push(ref);
  const at = out.indexOf(ref) + ('before' in place ? 0 : 1);
  return [...out.slice(0, at), self, ...out.slice(at)];
}

export async function placeInLineup(ctx: AppContext, p: Principal, scope: string, key: string, place: LineupPlace, surface: Surface): Promise<SteeringChange> {
  const doc = await steeringDoc(ctx, p);
  const cur = doc.scopes?.[scope] ?? {};
  return changeSteering(ctx, p, { scopes: { ...doc.scopes, [scope]: { ...cur, lineup: placed(cur.lineup ?? [], key, place) } } }, surface);
}
