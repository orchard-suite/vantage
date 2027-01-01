/**
 * The hub's own settings (VAN-5048 point 4): whether connectors and
 * publications wait for an admin, how many versions each document keeps,
 * how long a deleted workspace waits before its purge, and whether the
 * listener on each person's machine runs (ORC-0076); and what one
 * Sprout turn may spend, which Sprout's settings set (VAN-2034). The
 * deployment's values are the defaults; what an admin sets here wins, so a
 * change needs no redeploy. Every reader asks `hubPolicy` for them, never
 * the deployment's config.
 *
 * The setting sits in the organization's settings under `hub`, as only the
 * values that differ from the deployment's. The hub's own part is YAML at
 * `hub/settings`, the same values the Hub settings room sets; a turn's caps
 * are the `turns` part of the text at `sprout`.
 */
import { z } from 'zod';
import type { Config } from './config.ts';
import type { Db } from './db/db.ts';
import { orgSetting, setOrgSetting } from './org-settings.ts';

const KEY = 'hub';

/** The settings the Hub settings room sets. */
export const HUB_KEYS = ['CONNECTOR_APPROVAL', 'PUBLICATION_APPROVAL', 'RETENTION_VERSIONS', 'PURGE_GRACE_DAYS', 'LISTENERS'] as const;
/** What a Sprout turn may spend, which Sprout's settings set (VAN-2034 point 7). */
export const TURN_KEYS = ['SPROUT_TURN_USD', 'SPROUT_TURN_STEPS', 'SPROUT_BIG_JOB_USD', 'SPROUT_BIG_JOB_STEPS', 'SPROUT_BUILDER_USD'] as const;
/** The deployment settings the hub now holds, by their deployment names. */
export const POLICY_KEYS = [...HUB_KEYS, ...TURN_KEYS] as const;
export type PolicyKey = (typeof POLICY_KEYS)[number];
export type HubKey = (typeof HUB_KEYS)[number];
export type TurnKey = (typeof TURN_KEYS)[number];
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
        versions: z.number().int().min(1).max(1000).describe("Versions each document keeps, the newest; a space may keep its own count"),
        purge_grace_days: z.number().int().min(0).max(365).describe('Days a deleted space waits before the purge lets it go; it may be restored until then'),
      })
      .strict(),
    listeners: z
      .object({
        on: z.boolean().describe("The listener on each person's machine resumes their sessions when a wait ends; off quiets every one (ORC-0076)"),
      })
      .strict(),
  })
  .strict();

export type HubSettings = z.output<typeof HubSettingsSchema>;

/** What a Sprout turn may spend, as the `turns` part of Sprout's settings reads it. */
export const TurnCapsSchema = z
  .object({
    turn_usd: usd.describe('What one Sprout turn may cost, in US dollars'),
    turn_steps: z.number().int().min(1).max(200).describe('Steps one Sprout turn may take'),
    big_job_usd: usd.describe('What a turn that turns out to be a big job may cost: one that nears its cap and still gets somewhere moves to this by itself'),
    big_job_steps: z.number().int().min(1).max(2000).describe('Steps a turn that turns out to be a big job may take, and one stretch of a builder'),
    builder_usd: usd.describe('What one stretch of a builder, an agent at work on an item, may cost; one cut there starts again by itself'),
  })
  .strict();

export type TurnCaps = z.output<typeof TurnCapsSchema>;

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

/** The hub's own part of the policy, as the text and the room read it. */
export function settingsOf(p: HubPolicy): HubSettings {
  return {
    approvals: { connectors: p.CONNECTOR_APPROVAL, publications: p.PUBLICATION_APPROVAL },
    keeping: { versions: p.RETENTION_VERSIONS, purge_grace_days: p.PURGE_GRACE_DAYS },
    listeners: { on: p.LISTENERS },
  };
}

/** A turn's caps, as Sprout's settings read them. */
export const turnCapsOf = (p: HubPolicy): TurnCaps => ({ turn_usd: p.SPROUT_TURN_USD, turn_steps: p.SPROUT_TURN_STEPS, big_job_usd: p.SPROUT_BIG_JOB_USD, big_job_steps: p.SPROUT_BIG_JOB_STEPS, builder_usd: p.SPROUT_BUILDER_USD });

/** The part of the policy the hub's settings make. */
export function policyOf(s: HubSettings): Pick<HubPolicy, HubKey> {
  return {
    CONNECTOR_APPROVAL: s.approvals.connectors,
    PUBLICATION_APPROVAL: s.approvals.publications,
    RETENTION_VERSIONS: s.keeping.versions,
    PURGE_GRACE_DAYS: s.keeping.purge_grace_days,
    LISTENERS: s.listeners.on,
  };
}

/** The part of the policy a turn's caps make. */
const turnPolicyOf = (t: TurnCaps): Pick<HubPolicy, TurnKey> => ({ SPROUT_TURN_USD: t.turn_usd, SPROUT_TURN_STEPS: t.turn_steps, SPROUT_BIG_JOB_USD: t.big_job_usd, SPROUT_BIG_JOB_STEPS: t.big_job_steps, SPROUT_BUILDER_USD: t.builder_usd });

/** The keys a deployment sets that the hub follows, because nothing here changed them. */
export async function followsDeployment(db: Db, orgId: string): Promise<readonly PolicyKey[]> {
  const h = await held(db, orgId);
  return POLICY_KEYS.filter((k) => h[k] === undefined);
}

type Saved = { readonly before: HubPolicy; readonly after: HubPolicy; readonly changed: readonly PolicyKey[] };

/** Keeps the hub's own settings; a turn's caps stay as they were. */
export const saveHubSettings = (ctx: { readonly db: Db; readonly config: HubPolicy }, orgId: string, s: HubSettings): Promise<Saved> => savePolicy(ctx, orgId, policyOf(s));

/** Keeps a turn's caps; the hub's own settings stay as they were. */
export const saveTurnCaps = (ctx: { readonly db: Db; readonly config: HubPolicy }, orgId: string, t: TurnCaps): Promise<Saved> => savePolicy(ctx, orgId, turnPolicyOf(t));

/** Keeps part of the policy over the rest, holding only what differs from the deployment's, so a value left as it was follows the deployment. Answers what changed, before and after. */
async function savePolicy(ctx: { readonly db: Db; readonly config: HubPolicy }, orgId: string, part: Partial<HubPolicy>): Promise<Saved> {
  const before = await hubPolicy(ctx, orgId);
  const after = { ...before, ...part };
  const base = deployment(ctx.config);
  const keep = Object.fromEntries(POLICY_KEYS.filter((k) => after[k] !== base[k]).map((k) => [k, after[k]]));
  await setOrgSetting(ctx.db, orgId, KEY, keep);
  return { before, after, changed: POLICY_KEYS.filter((k) => before[k] !== after[k]) };
}
