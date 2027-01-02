/** The hub's catalog settings, checked when the hub starts: where it pushes its inventory, approvals, each person's load, and each item's features (CATALOG_PUSH, VAN-3021, VAN-3088, VAN-3211), and where it reads and decides a person's approvals from other systems (CATALOG_ASK, VAN-5013). */
import { z } from 'zod';

export const CatalogPushSchema = z
  .object({
    url: z.url().transform((u) => u.replace(/\/$/, '')).describe("The catalog's ingest address, such as https://catalog-ingest.example.com"),
    token: z.string().min(1).describe("The secret that holds the catalog source's token: a store name, or env:<NAME>"),
    approvals: z
      .object({
        blueprint: z.string().regex(/^[a-z][a-z0-9_]*$/).describe("The estate's approvals kind, such as it_approval"),
        person: z.string().includes('{email}').default('{email}').describe("How the catalog keys a person, over their email: '{email}', or 'person:{email}'"),
        delegate: z.string().min(1).optional().describe("The catalog's delegate for calling Vantage as the person who decides (its AUTH_DELEGATES); with one, the push declares the approve and decline actions"),
      })
      .strict()
      .optional(),
    people: z
      .object({
        blueprint: z.string().regex(/^[a-z][a-z0-9_]*$/).describe("The estate's kind for people, such as person: each vantage_person relates to it, linked by the estate's relation rule on email (VAN-3088)"),
        members: z.literal(true).optional().describe("Set once the estate's catalog keeps vantage_workspace and vantage_team to their members (ORC-1001 point 4): only then does a space's or a team's row name who belongs"),
      })
      .strict()
      .optional(),
    features: z
      .object({
        feature: z.string().regex(/^[a-z][a-z0-9_]*$/).default('sw_feature').describe("The estate's kind for a feature of its software, such as sw_feature: each vantage_item relates to the features its feature label names (VAN-3211, ORC-1011 point 8)"),
        domain: z.string().regex(/^[a-z][a-z0-9_]*$/).default('sw_domain').describe("The estate's kind for a domain of a program, such as sw_domain: each vantage_item relates to the domain its domain label names (ORC-1030)"),
      })
      .strict()
      .optional(),
  })
  .strict();

export type CatalogPush = z.output<typeof CatalogPushSchema>;

/** The hub's CATALOG_ASK setting: the catalog's API, the secret holding a token with actions.list, actions.ask, and queries.read, and where a person opens the catalog. */
export const CatalogAskSchema = z
  .object({
    url: z.url().transform((u) => u.replace(/\/$/, '')).describe("The catalog's API, such as https://catalog.example.com"),
    token: z.string().min(1).describe('The secret that holds a catalog token with actions.list and actions.ask, and queries.read for a dashboard\'s Orrery widgets: a store name, or env:<NAME>'),
    web: z
      .url()
      .transform((u) => u.replace(/\/$/, ''))
      .optional()
      .describe("The catalog's pages a person opens, such as https://orrery.example.com; with it an Orrery widget links its query there, and Sprout opens an action's form from there in a chat"),
  })
  .strict();

export type CatalogAsk = z.output<typeof CatalogAskSchema>;

/** The origin whose pages a chat may show in a frame: the catalog's own, for an action's form (VAN-5109); none where the hub names no address for it. */
export function catalogFrames(config: { readonly CATALOG_ASK?: string | undefined }): string[] {
  const web = catalogAsk(config)?.web;
  return web ? [new URL(web).origin] : [];
}

/** The setting, or undefined when the hub shows no other system's approvals. */
export function catalogAsk(config: { readonly CATALOG_ASK?: string | undefined }): CatalogAsk | undefined {
  return config.CATALOG_ASK ? CatalogAskSchema.parse(JSON.parse(config.CATALOG_ASK)) : undefined;
}
