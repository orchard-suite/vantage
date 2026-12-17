/**
 * The tiers a delivery path names (VAN-3171): an organization names its
 * own, and the hub starts it with test, staging, and production. A kind's
 * `deployment` and `switch` evidence name one of them, and each catalog or
 * switch store binding maps the names it reads to them.
 */
import { DEFAULT_TIERS, evidenceOf, type EvidenceKind } from '@vantage/model';
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import type { KindDef } from './kinds.ts';

const KEY = 'tiers';

export const TiersSchema = z
  .array(z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9-]{0,39}$/, 'a tier is lower case letters, digits, and dashes'))
  .min(1)
  .max(20)
  .refine((t) => new Set(t).size === t.length, { message: 'a tier is named once' });

/** The organization's tiers, in its order; the hub's three when it named none. */
export async function orgTiers(db: Db, orgId: string): Promise<string[]> {
  const parsed = TiersSchema.safeParse(await orgSetting(db, orgId, KEY));
  return parsed.success ? parsed.data : [...DEFAULT_TIERS];
}

/** The tiers a kind's path names, by a deployment or a switch. */
export function tiersNamed(def: Pick<KindDef, 'states'>): string[] {
  return def.states.flatMap((s) => (s.evidence ?? []).flatMap((e) => (TIERED.includes(evidenceOf(e).kind) ? [evidenceOf(e).value] : [])));
}

const TIERED: readonly EvidenceKind[] = ['deployment', 'switch'];

/** Refuses a kind whose path names a tier the organization does not hold. */
export async function checkTiers(db: Db, orgId: string, def: KindDef): Promise<void> {
  const named = tiersNamed(def);
  if (!named.length) return;
  const held = await orgTiers(db, orgId);
  const stray = [...new Set(named.filter((t) => !held.includes(t)))];
  if (stray.length) throw badRequest(`kind ${def.name} names ${stray.join(', ')}, which ${stray.length === 1 ? 'is not a tier' : 'are not tiers'} of this organization; a path names a tier (${held.join(', ')}), and each catalog or switch store binding maps its names to them under tiers (VAN-3171)`);
}

/** Keeps the organization's tiers; refuses to drop one a kind's path names. */
export async function saveTiers(db: Db, orgId: string, tiers: readonly string[]): Promise<{ readonly changed: boolean }> {
  const before = await orgTiers(db, orgId);
  if (JSON.stringify(before) === JSON.stringify(tiers)) return { changed: false };
  const kinds = await db.query<{ address: string; definition: KindDef }>('select address, definition from item_kinds where org_id = $1', [orgId]);
  const used = kinds.flatMap((k) => tiersNamed(k.definition).filter((t) => !tiers.includes(t)).map((t) => `${k.address} names ${t}`));
  if (used.length) throw badRequest(`a tier a path names stays: ${[...new Set(used)].join('; ')}. Change those paths first`);
  await setOrgSetting(db, orgId, KEY, tiers);
  return { changed: true };
}

/** The environment names a run's deployments carry that reach no tier the organization holds, mapped or as they stand, for the run's warnings. */
export function unmapped(deployments: readonly { readonly environment: string; readonly tier?: string | undefined }[], held: readonly string[]): string[] {
  return [...new Set(deployments.filter((d) => !held.includes(d.tier ?? d.environment.toLowerCase())).map((d) => d.environment.toLowerCase()))].sort();
}
