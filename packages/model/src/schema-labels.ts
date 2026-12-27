/**
 * The labels a kind publishes on its items: a few flat values the hub shows, sorts, and filters, and never reads the meaning of.
 * A label may carry a hint, and a choice a hint per value, that tell whoever sets it when it applies. A plain word an item
 * carries is a tag, kept by its space, never a label (VAN-3219).
 */
import { z } from 'zod';

export const LABEL_TYPES = ['text', 'number', 'money', 'date', 'choice'] as const;
export type LabelType = (typeof LABEL_TYPES)[number];

/** The most characters a label's own hint holds: one sentence that says what the label is for. */
export const LABEL_HINT_MAX = 160;
/** The most characters one choice's hint holds: when that value applies. */
export const CHOICE_HINT_MAX = 120;

export const KindLabelSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]*$/, 'lower case letters, digits, and underscores'),
    type: z.enum(LABEL_TYPES),
    title: z.string().optional(),
    hint: z.string().min(1).max(LABEL_HINT_MAX).optional().describe('One sentence that tells whoever sets the label what it is for and when to set it'),
    choices: z.array(z.string().min(1)).optional().describe('For a choice: the values it may take'),
    hints: z.record(z.string(), z.string().min(1).max(CHOICE_HINT_MAX)).optional().describe('For a choice: when each value applies, by the value'),
    min: z.number().optional().describe('For a number: the least it may be'),
    max: z.number().optional().describe('For a number: the most it may be'),
    required: z.literal(true).optional().describe('For a choice: every new item names one, and nobody clears it. Work an import, a mirror, or a copy brings with none takes the last choice'),
  })
  .strict()
  .refine((l) => !l.required || l.type === 'choice', { message: 'only a choice may be required', path: ['required'] });
