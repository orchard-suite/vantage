/**
 * A goal kind's `goals` block: the settings an estate writes once for its
 * goals. Its review categories, whether personal goals roll up into the
 * kind's goals, its words for a goal by shape, and its checkpoints: when each is due, the fields each
 * goal needs, the fields the person needs once, and the system the text
 * goes to. The hub names no review system and no rating scale of its own.
 */
import { z } from 'zod';

const ID = /^[a-z][a-z0-9-]*$/;

/** The facts of a goal a computed field may read. */
export const GOAL_FACTS = ['percent', 'value', 'target', 'state', 'confidence', 'title', 'weight', 'category'] as const;
export type GoalFact = (typeof GOAL_FACTS)[number];

const FieldMapSchema = z
  .object({
    from: z.number().optional().describe('For a number (percent, value, target, weight): this line holds from this number up; the line with the greatest from at or under the number says it'),
    is: z.string().min(1).max(80).optional().describe('For words (state, confidence, category): this line holds when the fact is exactly this'),
    says: z.string().min(1).max(200).describe('What the field says, in the estate\'s own words: Completed, In Progress, 4'),
  })
  .strict()
  .refine((m) => (m.from !== undefined) !== (m.is !== undefined), 'a map line names from (a number) or is (a word), one of them');

export const CheckpointFieldSchema = z
  .object({
    id: z.string().regex(ID, 'lower case letters, digits, and dashes').max(40),
    name: z.string().min(1).max(80).describe('The field as the review system names it'),
    reads: z.enum(GOAL_FACTS).optional().describe('A computed field: the fact of the goal it reads. percent is its progress, 0 to 100; value its current value with its unit; for a person\'s own field, percent is their goals\' percents by review weight'),
    map: z.array(FieldMapSchema).min(1).max(20).optional().describe('With reads: the fact in the estate\'s own words or scale, such as Completed at 100 and In Progress below it; absent, the fact reads as it stands'),
    drafted: z.literal(true).optional().describe('A drafted field: the goals job writes it in the owner\'s voice from the goal\'s notes and measures since the last checkpoint, and the person changes it'),
    ask: z.string().min(1).max(400).optional().describe('With drafted: what the field asks for, in the review system\'s words, for whoever drafts it'),
    max: z.number().int().min(1).max(4000).optional().describe('With drafted: the most characters the review system takes'),
  })
  .strict()
  .refine((f) => (f.reads !== undefined) !== (f.drafted === true), 'a field is computed (reads) or drafted, one of them')
  .refine((f) => f.map === undefined || f.reads !== undefined, 'map goes with reads')
  .refine((f) => (f.ask === undefined && f.max === undefined) || f.drafted === true, 'ask and max go with drafted');

const unique = (fields: readonly { readonly id: string }[]): boolean => new Set(fields.map((f) => f.id)).size === fields.length;

export const CheckpointSchema = z
  .object({
    id: z.string().regex(ID, 'lower case letters, digits, and dashes').max(40),
    name: z.string().min(1).max(80).describe('The checkpoint as people name it: Mid-year review'),
    due: z
      .object({ month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31).optional() })
      .strict()
      .optional()
      .describe('When it is due each year: a month and a day of the goal\'s year; the last day of the month when no day is named'),
    every: z.literal('week').optional().describe('In place of due: it comes round every week, due on the Friday'),
    opens: z.number().int().min(1).max(120).optional().describe('With due: how many days before it is due its ask is filed for each person; 14 when absent'),
    system: z.string().min(1).max(80).optional().describe('The name of the system the person copies the text into; the hub types nothing into it'),
    goal: z.array(CheckpointFieldSchema).max(20).optional().describe('The fields each goal needs'),
    person: z.array(CheckpointFieldSchema).max(20).optional().describe('The fields the person needs once, across their goals'),
  })
  .strict()
  .refine((c) => (c.due !== undefined) !== (c.every !== undefined), 'a checkpoint names due (a month and day) or every: week, one of them')
  .refine((c) => c.opens === undefined || c.due !== undefined, 'opens goes with due')
  .refine((c) => unique(c.goal ?? []) && unique(c.person ?? []), 'a field id is named once among a checkpoint\'s goal fields, and once among its person fields')
  .refine((c) => (c.person ?? []).every((f) => f.reads === undefined || f.reads === 'percent'), 'a person\'s computed field reads percent: their goals\' percents by review weight');

export const GoalsSchema = z
  .object({
    categories: z.array(z.string().min(1).max(80)).max(50).optional().describe('The values a goal\'s category label may take, as an HR review system names them; a goal with another is flagged on its card, never refused'),
    contributors: z.boolean().optional().describe('Whether a person\'s own goal may link part-of this kind\'s goals; true when absent'),
    reviews: z
      .object({ mid: z.number().int().min(1).max(12).optional(), end: z.number().int().min(1).max(12).optional() })
      .strict()
      .optional()
      .describe('The months the mid-year and year-end reviews are due, 6 and 12 when absent. Read only when the kind lists no checkpoints: each is then a checkpoint with a comment and a percent'),
    words: z
      .object({ parent: z.string().min(1).max(40).optional(), leaf: z.string().min(1).max(40).optional() })
      .strict()
      .optional()
      .describe('What the kind calls a goal by its shape: parent names one with child goals (Objective when absent), leaf one with a measure and no child goals (Key result when absent). No goal has a type of its own'),
    checkpoints: z
      .array(CheckpointSchema)
      .min(1)
      .max(12)
      .refine(unique, 'a checkpoint id is named once')
      .optional()
      .describe('The checkpoints of the estate\'s review year (VAN-3161): when each is due, the fields each goal and the person need, and the system the text goes to. Absent, a kind has a weekly check-in that asks for confidence, and the two reviews its reviews months name'),
  })
  .strict();

export type GoalsBlock = z.infer<typeof GoalsSchema>;
export type CheckpointBlock = z.infer<typeof CheckpointSchema>;
export type CheckpointFieldBlock = z.infer<typeof CheckpointFieldSchema>;
