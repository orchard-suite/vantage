/** The labels a kind publishes on its items: a few flat values the hub shows, sorts, and filters, and never reads the meaning of. */
import { z } from 'zod';

export const LABEL_TYPES = ['text', 'number', 'money', 'date', 'choice'] as const;
export type LabelType = (typeof LABEL_TYPES)[number];

export const KindLabelSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]*$/, 'lower case letters, digits, and underscores'),
    type: z.enum(LABEL_TYPES),
    title: z.string().optional(),
    choices: z.array(z.string().min(1)).optional().describe('For a choice: the values it may take'),
    min: z.number().optional().describe('For a number: the least it may be'),
    max: z.number().optional().describe('For a number: the most it may be'),
  })
  .strict();
