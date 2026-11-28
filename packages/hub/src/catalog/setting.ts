/** Where the hub pushes its inventory and approvals (VAN-3021): the hub's CATALOG_PUSH setting, checked when the hub starts. */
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
  })
  .strict();

export type CatalogPush = z.output<typeof CatalogPushSchema>;

