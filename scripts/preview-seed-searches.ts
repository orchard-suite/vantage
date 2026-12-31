/**
 * The preview hub's searches (VAN-3127): what people and agents looked for
 * in Beacon and across the hub over the last days, some of it nowhere to be
 * found, for the Analytics tables and the Health room.
 */
import { dayOf } from '../packages/hub/src/day.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import type { Address } from '../packages/hub/src/text/address.ts';
import { keepSearch, type Door } from '../packages/hub/src/searches/keep.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

/** The words, how many times, whether they found anything, and the door. */
type Said = readonly [string, number, boolean, Door];

const BEACON: readonly Said[] = [
  ['returns rota', 4, false, 'tools'],
  ['packing slip', 9, true, 'tools'],
  ['late delivery', 6, true, 'sprout'],
  ['gift wrap price', 3, false, 'tools'],
  ['label printer', 5, true, 'cli'],
  ['courier|carrier', 2, false, 'tools'],
];
const HUB: readonly Said[] = [
  ['opening hours', 7, false, 'web'],
  ['refund policy', 12, true, 'web'],
  ['stock count', 8, true, 'web'],
  ['holiday rota', 3, false, 'web'],
  ['price list', 4, true, 'api'],
];

export async function seedSearches(t: TestApp, p: Principal, space: string): Promise<void> {
  const keep = async (said: readonly Said[], at: Address): Promise<void> => {
    for (const [query, times, found, door] of said) for (let i = 0; i < times; i++) await keepSearch(t.ctx, p, { door, query, found, pattern: query.includes('|'), at });
  };
  // Some of it was earlier this week, as far back as the week goes.
  await keep(BEACON.map(([q, n, f, d]) => [q, Math.ceil(n / 2), f, d]), { kind: 'workspace', workspace: space });
  await keep(HUB.map(([q, n, f, d]) => [q, Math.ceil(n / 2), f, d]), { kind: 'root' });
  await t.ctx.db.query("update search_counts set day = greatest($1::date - 1, date_trunc('week', $1::date)::date)", [dayOf()]);
  await keep(BEACON, { kind: 'workspace', workspace: space });
  await keep(HUB, { kind: 'root' });
}
