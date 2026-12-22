/**
 * How the organization's work items are written (VAN-3150): the shape's
 * section names, the limits the hub warns past, the rules, and worked
 * examples. The defaults here are the house's; a Platform admin changes them
 * on the admin page Writing, and the guide topic `guide#writing-an-item`
 * is drawn from what the organization keeps.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { audit, type Surface } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { WRITTEN_TITLE_MAX } from '@vantage/model/too-long';
import { can } from '../roles.ts';

const KEY = 'writing';

export const DEFAULT_RULES: readonly string[] = [
  'Write for someone outside the team, reading on a phone. Small words, short sentences, one fact per sentence, active voice.',
  'Say what changes, and for whom, first. Detail comes after.',
  'Say why as a real problem someone has today. If you do not know why, ask; never invent a reason.',
  "Use the work's own words: a dealer, a promo period, a fixture, a deploy. Explain a word only when someone outside the team would not know it, once, right after you use it. Never explain a common word.",
  'Name a record or an item with its title, or say what it decided. Its key alone tells a person nothing.',
  'Write a line of Done when as something a person can see or check, never as code. The exact check goes in a bullet under it.',
  'Keep file paths, commands, settings, and the records the work follows in the last section. Give only what the worker cannot find alone.',
  'One item, one change. Split work that does two things.',
  'Leave out a section with nothing to say. A small item can be three lines.',
];

const SOFTWARE = `---
title: Prices load in under a second at checkout
---
Shoppers see their total at once when they open checkout.

## Why
Checkout waits up to four seconds for prices. One shopper in ten leaves before it loads.

## Done when
- The checkout total shows in under a second for nine shoppers in ten.
  - The checkout load test reports p90 under 1,000 ms.
- A price change shows at checkout within a minute.
  - The cache test changes a price and reads it back.

## Not in this
- The cart page. It has its own item.

## For the agent
- Decision: SHOP-2001 (Prices come from one cache).
- The price reads are in \`api/prices.ts\`; follow the cache in \`api/stock.ts\`.`;

const REQUEST = `---
title: The spring sale banner is on every store's home page
---
Each store's home page shows the spring sale banner from March 1 to March 21.

## Why
The sale starts March 1. A store with no banner misses the first week's shoppers.

## Done when
- Every store's home page shows the banner on March 1.
- The banner comes down on March 22.
- A phone shows the small banner, never the wide one.

## For the agent
- The wide and small banners are in the shared folder \`Spring sale\`.`;

const SMALL = `---
title: March sales by store are in the reports folder
---
Finance gets March's sales, one tab a store, by April 3.

## Done when
- The March workbook is in the reports folder, one tab a store.`;

export const DEFAULT_EXAMPLES: readonly Example[] = [
  { name: 'A change to software', text: SOFTWARE },
  { name: 'A request from another team', text: REQUEST },
  { name: 'A small item', text: SMALL },
];

const Heading = z.string().trim().min(1).max(40).regex(/^[^#\n]+$/, 'a section name is one line with no #');

/** The hub's inside words, each with the everyday words a person reads in its place (VAN-3187 point 3). Whole words and phrases, in lower case. */
export const DEFAULT_PLAIN: Readonly<Record<string, string>> = {
  triage: 'sort',
  triaging: 'being sorted',
  claimed: 'taken',
  'claim it': 'take it',
  delegated: 'handed to an agent',
  delegate: 'hand to an agent',
  horizon: 'when it is planned',
  'its kind': 'its type of work',
  'its owner': 'who answers for it',
  // A newcomer meets these in titles (VAN-0023): each needs the glossary.
  'the hub': 'Vantage',
  estate: "the company's systems",
  steward: 'who looks after it',
  footing: 'what it stands on',
  frontier: 'what can start next',
  orphan: 'part of nothing',
  'done when': 'what done means',
  criterion: 'check',
  criteria: 'checks',
  handout: 'what an agent was handed',
  // A link between items is never named to a person (VAN-5084): they read what it means.
  'wait link': 'what it is blocked by',
  'wait links': 'what it is blocked by',
  'waits-on': 'blocked by',
  'part-of': 'part of',
  'came-from': 'came from',
  'no model': 'no AI',
};

export const WritingSchema = z
  .object({
    warn: z.boolean().default(true).describe('Whether a write past a limit comes back with what reads hard'),
    limits: z
      .object({
        title: z.number().int().min(20).max(WRITTEN_TITLE_MAX).default(65).describe('Characters in a title before the hub warns'),
        opening: z.number().int().min(60).max(600).default(160).describe('Characters in the opening before the first section'),
        line: z.number().int().min(8).max(80).default(25).describe('Words in one line of Done when'),
      })
      .strict()
      .prefault({}),
    sections: z
      .object({ why: Heading.default('Why'), out: Heading.default('Not in this'), agent: Heading.default('For the agent') })
      .strict()
      .prefault({}),
    plain: z.record(z.string().trim().toLowerCase().min(2).max(40), z.string().trim().min(1).max(60)).default({ ...DEFAULT_PLAIN }).describe("The hub's inside words, each with the everyday words a person reads in its place; a write that uses one comes back with the other"),
    rules: z.array(z.string().trim().min(1).max(400)).min(1).max(30).default([...DEFAULT_RULES]),
    examples: z
      .array(z.object({ name: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(4000) }).strict())
      .max(8)
      .default(DEFAULT_EXAMPLES.map((e) => ({ ...e }))),
  })
  .strict();

export type Writing = z.output<typeof WritingSchema>;
export interface Example {
  readonly name: string;
  readonly text: string;
}

export const DEFAULT_WRITING: Writing = WritingSchema.parse({});

/** The organization's rules; one that kept none, or kept some that no longer read, writes by the defaults. */
export async function writingSetting(db: Db, orgId: string): Promise<Writing> {
  const parsed = WritingSchema.safeParse((await orgSetting(db, orgId, KEY)) ?? {});
  return parsed.success ? parsed.data : DEFAULT_WRITING;
}

/** Whether the organization writes by the defaults. */
export const isDefault = (w: Writing): boolean => JSON.stringify(w) === JSON.stringify(DEFAULT_WRITING);

/** Keeps the rules a Platform admin sends; `reset` goes back to the defaults. Every change is audited. */
export async function writeWriting(ctx: AppContext, p: Principal, input: unknown, surface: Surface): Promise<{ status: 'saved' | 'unchanged'; writing: Writing }> {
  if (!can(p, 'hub', 'act')) throw forbidden('only whoever acts in Hub settings changes how items are written');
  const reset = typeof input === 'object' && input !== null && (input as { reset?: unknown }).reset === true;
  const r = reset ? { success: true as const, data: DEFAULT_WRITING } : WritingSchema.safeParse(input);
  if (!r.success) throw badRequest(`the writing rules do not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'rules'}: ${i.message}`).join('; ')}`);
  const names = [r.data.sections.why, r.data.sections.out, r.data.sections.agent, 'Done when'].map((s) => s.toLowerCase());
  if (new Set(names).size !== names.length) throw badRequest('each section has its own name, and none is Done when');
  const before = await writingSetting(ctx.db, p.orgId);
  if (JSON.stringify(before) === JSON.stringify(r.data)) return { status: 'unchanged', writing: before };
  await setOrgSetting(ctx.db, p.orgId, KEY, r.data);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'writing.settings', surface, target: KEY });
  return { status: 'saved', writing: r.data };
}
