/**
 * The hub's DESK_MAIL setting: the kind the estate's catalog keeps the mail
 * of its people with customers under, how each mail is tied to its customer
 * and to who wrote it, and which of it is customer mail. The fields of a
 * mail are the catalog's contract (docs/deploy.md, Customer mail on a
 * desk); only names an estate picks are here. The catalog itself is
 * CATALOG_ASK's.
 */
import { z } from 'zod';
import { every, some, type Filter } from '../day/calls/catalog.ts';

const name = z.string().regex(/^[a-z][a-z0-9_]*$/);

export const DeskMailSchema = z
  .object({
    mail: name.describe('The kind of a mail'),
    customer: z.object({ kind: name, relation: name.describe("A mail's relation to its customer") }).strict(),
    contact: name.optional().describe("A mail's relation to the person at the customer who wrote it, or was written to"),
    filter: z.record(z.string(), z.unknown()).optional().describe('A catalog filter that holds for customer mail alone; none takes every mail tied to a customer'),
    unnamed: z.record(z.string(), z.unknown()).optional().describe('A catalog filter that holds for mail from a customer the catalog cannot name yet; none shows only mail tied to a customer'),
  })
  .strict();

export type DeskMailSetting = z.output<typeof DeskMailSchema>;

/** What a customer sent: mail tied to one, and where the setting says how to tell it, mail from one the catalog cannot name yet. */
export function fromCustomers(s: DeskMailSetting): Filter {
  const named = { relation: s.customer.relation, op: 'exists' };
  const tied = every(named, ...(s.filter ? [s.filter] : []));
  return s.unnamed ? some(tied, every({ not: named }, s.unnamed)) : tied;
}

/** The setting, or undefined when the hub reads no mail from the catalog. */
export function deskMail(config: { readonly DESK_MAIL?: string | undefined }): DeskMailSetting | undefined {
  return config.DESK_MAIL ? DeskMailSchema.parse(JSON.parse(config.DESK_MAIL)) : undefined;
}
