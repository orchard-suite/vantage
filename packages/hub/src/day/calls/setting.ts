/**
 * The hub's DAY_CALLS setting: the kinds the estate's catalog keeps its
 * queue calls, its customers, and their contacts under, how each is linked,
 * the action that names a caller, and the facts a call's card shows. The
 * fields of a call are the catalog's contract (docs/deploy.md, Calls in a
 * person's day); only names an estate picks are here. The catalog itself is
 * CATALOG_ASK's.
 */
import { z } from 'zod';

const kind = z.string().regex(/^[a-z][a-z0-9_]*$/);
const relation = z.string().regex(/^[a-z][a-z0-9_]*$/);

const FactSchema = z
  .object({
    label: z.string().min(1).describe('What the fact says, such as Open ticket'),
    icon: z.enum(['monitor', 'flag', 'page', 'users']).default('flag'),
    bad: z.boolean().default(false).describe('Whether it is trouble, so it shows red'),
    kind: kind.describe('The kind the fact is read from'),
    filter: z.record(z.string(), z.unknown()).describe('A catalog filter; {customer} in it is the key of the customer who called'),
    title: z.string().optional().describe('The field its words come from; none shows the label alone'),
    at: z.string().optional().describe('The field that says when; the newest shows'),
    teams: z.array(z.string()).optional().describe('The keys of the teams it is for, by the queue the call came to; none is for all'),
  })
  .strict();

export const DayCallsSchema = z
  .object({
    call: kind.describe('The kind of a call to a queue'),
    queue: kind.describe('The kind of a queue'),
    customer: z
      .object({
        kind,
        relation: relation.describe("A call's relation to its customer, as the catalog works it out"),
        said: relation.optional().describe('Its relation to the customer a person said, which wins'),
        noun: z.string().min(1).describe('What a customer is called, in one word, such as store'),
      })
      .strict(),
    contact: z.object({ kind, relation: relation.describe("A call's relation to the person who called"), customer: relation.describe("A contact's relation to its customer") }).strict().optional(),
    none: z.string().optional().describe("A call's yes or no field that says its caller is no customer"),
    name: z.string().optional().describe('The action that names a caller, with the inputs customer, contact, and none; without one nobody is asked who called'),
    facts: z.array(FactSchema).max(6).default([]),
  })
  .strict();

export type DayCalls = z.output<typeof DayCallsSchema>;
export type CallFact = DayCalls['facts'][number];

/** The setting, or undefined when the hub reads no calls. */
export function dayCalls(config: { readonly DAY_CALLS?: string | undefined }): DayCalls | undefined {
  return config.DAY_CALLS ? DayCallsSchema.parse(JSON.parse(config.DAY_CALLS)) : undefined;
}
