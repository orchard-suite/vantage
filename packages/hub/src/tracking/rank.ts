/**
 * An item's place among the items of its kind (VAN-3006). A rank is a
 * fraction written in base-36 digits with no trailing zero, so a rank
 * always fits between any two others and a move rewrites one row. Ranks
 * compare byte by byte, in SQL (`collate "C"`) and here. Items show by
 * horizon, nearest first (horizon.ts), then by rank, then newest first;
 * an item with no rank shows after the ranked ones.
 */
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import type { KindDef } from './kinds.ts';
import { hasHorizon, HORIZONS } from './horizon.ts';
import { horizonSql } from './item-facts.ts';

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Where an item goes: first or last in its horizon, or beside another item there. */
export type Place = 'first' | 'last' | { readonly before: string } | { readonly after: string };

/** A rank strictly between `a` (or the start, '') and `b` (or the end, null). */
export function rankBetween(a: string, b: string | null): string {
  if (b !== null && a >= b) throw new Error(`no rank between ${a} and ${b}`);
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? '0') === b[n]) n++;
    if (n > 0) return b.slice(0, n) + rankBetween(a.slice(n), b.slice(n));
  }
  const lo = a ? DIGITS.indexOf(a[0]!) : 0;
  const hi = b !== null ? DIGITS.indexOf(b[0]!) : DIGITS.length;
  if (hi - lo > 1) return DIGITS[Math.round((lo + hi) / 2)]!;
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return DIGITS[lo]! + rankBetween(a.slice(1), null);
}

/** The horizons a kind's items are grouped by, nearest first, when they have one (horizon.ts). */
export function horizonOf(def: Pick<KindDef, 'base' | 'root'>): readonly string[] | undefined {
  return hasHorizon(def) ? HORIZONS : undefined;
}

/** The SQL that orders one kind's items (aliased `i`) as every list shows them: by horizon, nearest first, when the kind has one, then by place. */
export function orderSql(horizons: boolean): string {
  return `${horizons ? `coalesce(array_position(array[${HORIZONS.map((h) => `'${h}'`).join(', ')}], ${horizonSql('i')}), 2147483647), ` : ''}i.rank nulls last, i.updated_at desc, i.key`;
}

interface Peer {
  readonly id: string;
  readonly key: string;
  readonly rank: string | null;
}

/** What a placement writes: the item's rank, and a rank for each unranked item shown before it, in the order shown. */
export interface Placement {
  readonly rank: string;
  readonly peers: readonly { readonly id: string; readonly rank: string }[];
  readonly words: string;
}

/**
 * Works out where an item goes among the items of its kind in the same
 * horizon, `self` aside. Beside another item, that item must stand in the
 * same horizon, which only a plan changes (horizon.ts). A new item is in
 * no plan, so it is placed among the work that is later.
 */
export async function placement(tx: Db, kind: { readonly id: string; readonly definition: KindDef }, self: { readonly id: string; readonly key: string }, place: Place): Promise<Placement> {
  const horizon = hasHorizon(kind.definition) ? ((await tx.query<{ h: string | null }>(`select ${horizonSql('i')} as h from items i where i.id = $1`, [self.id]))[0]?.h ?? 'later') : undefined;
  const params: unknown[] = [kind.id, self.id];
  if (horizon !== undefined) params.push(horizon);
  const peers = await tx.query<Peer>(`select i.id, i.key, i.rank from items i where i.kind_id = $1 and i.id <> $2${horizon !== undefined ? ` and ${horizonSql('i')} = $3` : ''} order by ${orderSql(false)}`, params);
  const where = horizon ? ` in ${horizon}` : '';
  let at: number;
  if (place === 'first') at = 0;
  else if (place === 'last') at = peers.length;
  else {
    const ref = 'before' in place ? place.before : place.after;
    if (ref.trim().toUpperCase() === self.key) throw badRequest(`${self.key} cannot be placed beside itself`);
    const i = peers.findIndex((x) => x.key === ref.trim().toUpperCase());
    if (i < 0) throw badRequest(`${ref} is not a ${kind.definition.name} item${where}; an item is placed beside one in its own horizon, which a plan sets: put it in a plan to move it nearer (VAN-3211)`);
    at = 'before' in place ? i : i + 1;
  }
  // An item shown before the new place that has no rank yet gets one, in the order it shows, so the place holds.
  const ranked: { id: string; rank: string }[] = [];
  let prev = '';
  for (const x of peers.slice(0, at)) {
    if (x.rank !== null) prev = x.rank;
    else {
      prev = rankBetween(prev, null);
      ranked.push({ id: x.id, rank: prev });
    }
  }
  const next = peers[at]?.rank ?? null;
  const words = place === 'first' || place === 'last' ? `${place}${where}` : 'before' in place ? `before ${place.before.trim().toUpperCase()}` : `after ${place.after.trim().toUpperCase()}`;
  return { rank: rankBetween(prev, ranked.length ? null : next), peers: ranked, words };
}
