/**
 * The hub's own settings (VAN-5048 point 4): whether connectors and
 * publications wait for an admin, how many versions each document keeps,
 * how long a deleted workspace waits before its purge, and what one Sprout
 * turn may spend. The deployment's values are the defaults; what an admin
 * sets here wins, so a change needs no redeploy. Every reader asks
 * `hubPolicy` for them, never the deployment's config.
 *
 * The setting sits in the organization's settings under `hub`, as only the
 * values that differ from the deployment's. Its text is YAML at
 * `hub/settings`, the same values the Hub settings room sets.
 */
import { z } from 'zod';
import type { Config } from './config.ts';
import type { Db } from './db/db.ts';
import { orgSetting, setOrgSetting } from './org-settings.ts';

const KEY = 'hub';

/** The deployment settings the hub now holds, by their deployment names. */
export const POLICY_KEYS = ['CONNECTOR_APPROVAL', 'PUBLICATION_APPROVAL', 'RETENTION_VERSIONS', 'PURGE_GRACE_DAYS', 'SPROUT_TURN_USD', 'SPROUT_TURN_STEPS', 'SPROUT_BACKGROUND_USD', 'SPROUT_BACKGROUND_STEPS'] as const;
export type PolicyKey = (typeof POLICY_KEYS)[number];
export type HubPolicy = Pick<Config, PolicyKey>;

const usd = z.number().min(0.01).max(1_000_000);

/** The text at `hub/settings`, every value in place. */
export const HubSettingsSchema = z
  .object({
    approvals: z
      .object({
        connectors: z.boolean().describe('A new or changed connector sends nothing until an admin approves it'),
        publications: z.boolean().describe('A new or changed publication sends nothing until an admin approves it'),
      })
      .strict(),
    keeping: z
      .object({
        versions: z.number().int().min(1).max(1000).describe("Versions each document keeps, the newest; a workspace may keep its own count"),
        purge_grace_days: z.number().int().min(0).max(365).describe('Days a deleted workspace waits before the purge lets it go; it may be restored until then'),
      })
      .strict(),
    sprout: z
      .object({
        turn_usd: usd.describe('What one Sprout turn may cost, in US dollars'),
        turn_steps: z.number().int().min(1).max(200).describe('Steps one Sprout turn may take'),
        background_usd: usd.describe('The most a turn sent to the background may cost'),
        background_steps: z.number().int().min(1).max(2000).describe('The most steps a turn sent to the background may take'),
      })
      .strict(),
  })
  .strict();

export type HubSettings = z.output<typeof HubSettingsSchema>;

const Stored = z.object(Object.fromEntries(POLICY_KEYS.map((k) => [k, z.union([z.boolean(), z.number()]).optional()]))).partial();

const deployment = (c: HubPolicy): HubPolicy => Object.fromEntries(POLICY_KEYS.map((k) => [k, c[k]])) as unknown as HubPolicy;

/** What the hub holds over the deployment: only the values an admin changed. */
async function held(db: Db, orgId: string): Promise<Partial<Record<PolicyKey, boolean | number>>> {
  const parsed = Stored.safeParse((await orgSetting(db, orgId, KEY)) ?? {});
  return parsed.success ? (parsed.data as Partial<Record<PolicyKey, boolean | number>>) : {};
}

/** The settings in force for an organization: each value the hub holds, else the deployment's. */
export async function hubPolicy(ctx: { readonly db: Db; readonly config: HubPolicy }, orgId: string): Promise<HubPolicy> {
  return { ...deployment(ctx.config), ...(await held(ctx.db, orgId)) } as HubPolicy;
}

/** The policy as the text and the room read it. */
export function settingsOf(p: HubPolicy): HubSettings {
  return {
    approvals: { connectors: p.CONNECTOR_APPROVAL, publications: p.PUBLICATION_APPROVAL },
    keeping: { versions: p.RETENTION_VERSIONS, purge_grace_days: p.PURGE_GRACE_DAYS },
    sprout: { turn_usd: p.SPROUT_TURN_USD, turn_steps: p.SPROUT_TURN_STEPS, background_usd: p.SPROUT_BACKGROUND_USD, background_steps: p.SPROUT_BACKGROUND_STEPS },
  };
}

/** The policy the settings make. */
export function policyOf(s: HubSettings): HubPolicy {
  return {
    CONNECTOR_APPROVAL: s.approvals.connectors,
    PUBLICATION_APPROVAL: s.approvals.publications,
    RETENTION_VERSIONS: s.keeping.versions,
    PURGE_GRACE_DAYS: s.keeping.purge_grace_days,
    SPROUT_TURN_USD: s.sprout.turn_usd,
    SPROUT_TURN_STEPS: s.sprout.turn_steps,
    SPROUT_BACKGROUND_USD: s.sprout.background_usd,
    SPROUT_BACKGROUND_STEPS: s.sprout.background_steps,
  };
}

/** The keys a deployment sets that the hub follows, because nothing here changed them. */
export async function followsDeployment(db: Db, orgId: string): Promise<readonly PolicyKey[]> {
  const h = await held(db, orgId);
  return POLICY_KEYS.filter((k) => h[k] === undefined);
}

/** Keeps the settings, holding only what differs from the deployment's, so a value left as it was follows the deployment. Answers what changed, before and after. */
export async function saveHubSettings(ctx: { readonly db: Db; readonly config: HubPolicy }, orgId: string, s: HubSettings): Promise<{ readonly before: HubPolicy; readonly after: HubPolicy; readonly changed: readonly PolicyKey[] }> {
  const before = await hubPolicy(ctx, orgId);
  const after = policyOf(s);
  const base = deployment(ctx.config);
  const keep = Object.fromEntries(POLICY_KEYS.filter((k) => after[k] !== base[k]).map((k) => [k, after[k]]));
  await setOrgSetting(ctx.db, orgId, KEY, keep);
  return { before, after, changed: POLICY_KEYS.filter((k) => before[k] !== after[k]) };
}
