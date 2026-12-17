/**
 * What a delivery path reads as proof (VAN-3059): the kinds of evidence a
 * stage names, the tiers a deployment or a feature switch goes to
 * (VAN-3171), and the named checks a kind declares, each a call to an
 * estate's own service whose answer passes or fails it (VAN-3063).
 */
import { z } from 'zod';

export const CheckNameSchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'a check is named in lower case letters, digits, and dashes');

/**
 * A check a kind declares (VAN-3063): the http connector named calls the
 * estate's service, with its own headers and secrets, from the connector
 * pool, never the hub; the value it reads passes or fails the check.
 */
export const KindCheckSchema = z
  .object({
    connector: z.string().min(1).max(120).describe('The http connector that makes the call, by name: its URL is the service, and its headers, secrets and all, go with every call'),
    path: z.string().min(1).max(500).optional().describe('Added to the connector\'s URL, a template over the item: /tests/{{key}}. {{key}} is the item\'s key, {{commit}} its newest commit as host/owner/name@sha. Default the URL itself'),
    method: z.enum(['GET', 'POST']).optional().describe('Default GET, or POST when a body is given'),
    body: z.record(z.string(), z.string()).optional().describe('A JSON object sent with a POST, each value a template over the item'),
    read: z.string().min(1).max(200).describe('JSONPath to the value read from the answer: $.status'),
    pass: z.array(z.union([z.string(), z.number(), z.boolean()])).min(1).max(20).describe('The values that pass it; any other value, no value, or a failed call fails it'),
    timeout: z.number().int().min(1).max(60).optional().describe('Seconds a call may take, default 10; a call past it fails the check'),
    description: z.string().max(500).optional(),
  })
  .strict();
export type KindCheck = z.output<typeof KindCheckSchema>;

export const KindChecksSchema = z.record(CheckNameSchema, KindCheckSchema);

/**
 * The kinds of evidence a lifecycle state may name (VAN-3059). Each is one
 * key on an evidence entry, whose value says which one of its kind: a branch
 * or a tag by glob, a deployment by tier, a check by its name, a pipeline's
 * passed tests by the pipeline's glob, and a feature switch by the tier it
 * is on for (VAN-3171). The hub reads each kind through its own reader, so
 * a new kind is one more name here and one more reader in the hub.
 */
export const EVIDENCE_KINDS = ['branch', 'release', 'deployment', 'check', 'test', 'switch'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

/**
 * A tier of environment a delivery path names (VAN-3171): never a spelling.
 * Each source that reads deployments maps the names it finds to a tier, and
 * an organization names its own tiers; the hub starts it with these.
 */
export const DEFAULT_TIERS: readonly string[] = ['test', 'staging', 'production'];
export const TierSchema = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9-]{0,39}$/, 'a tier is lower case letters, digits, and dashes');

/** One piece of evidence that can put an item in a state: exactly one kind key, and shared modifiers. */
export const EvidenceEntrySchema = z
  .object({
    branch: z.string().min(1).max(200).optional().describe('A branch that carries every commit, by glob: main, release/*'),
    release: z.string().min(1).max(200).optional().describe('A release tag that carries every commit, by glob: v*'),
    deployment: TierSchema.optional().describe("The tier a deployment that carries every commit went to, one the organization holds: production, test. Each catalog binding maps its environments' names to tiers"),
    check: CheckNameSchema.optional().describe('A check the kind declares, by name (VAN-3063): its newest answer on the item passed'),
    test: z.string().min(1).max(200).optional().describe("A pipeline whose test runs all passed on a version that carries every commit, by the pipeline's name as a glob: *, shop-ci (VAN-3171). The forge that ran it keeps the runs"),
    switch: TierSchema.optional().describe('The tier a feature switch that names the item is on for, one the organization holds: production (VAN-3171). The switch store keeps it, and the switch names the item in its work tag'),
    undeployed: z.literal(true).optional().describe('Applies only to a repository the catalog shows no deployment for, such as a library that ships on its tag'),
  })
  .strict()
  .refine((e) => EVIDENCE_KINDS.filter((k) => e[k] !== undefined).length === 1, { message: `an evidence entry names exactly one of ${EVIDENCE_KINDS.join(', ')}` });

export type EvidenceEntry = z.output<typeof EvidenceEntrySchema>;

/** The one kind an evidence entry names, and its value. */
export function evidenceOf(e: EvidenceEntry): { kind: EvidenceKind; value: string } {
  const kind = EVIDENCE_KINDS.find((k) => e[k] !== undefined)!;
  return { kind, value: e[kind]! };
}
