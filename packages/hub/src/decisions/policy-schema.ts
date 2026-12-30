/**
 * A ruling policy's shape (VAN-2016): who may rule, how many must accept,
 * and the fields a layer sets. A leaf with no imports of the hub's own, so
 * any module may load it first.
 */
import { z } from 'zod';

/** Who may rule, as a policy names them. */
export const RULER_WORDS = ['steward', 'owner', 'record-owner', 'deciders'] as const;
export type RulerWord = (typeof RULER_WORDS)[number];

const RulerSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((r) => (RULER_WORDS as readonly string[]).includes(r) || /^person:\S+$/.test(r) || /^team:\S+$/.test(r), {
    message: `a ruler is person:<address>, team:<name>, or one of ${RULER_WORDS.join(', ')}`,
  });

const FIELDS = {
  rulers: z.array(RulerSchema).min(1).max(50).optional().describe('Who may rule: person:<address>, team:<name>, steward, owner, record-owner, deciders'),
  needs: z.number().int().min(1).max(20).optional().describe('How many different rulers must accept the same revision'),
  separate: z.boolean().optional().describe('Whether a person who wrote a revision of the proposal counts for nothing in its ruling'),
  agents: z.boolean().optional().describe('Whether an agent acting for a ruler may rule for them, in a session or under a delegation that lists rule'),
  escalate_days: z.number().int().min(1).max(365).optional().describe('After a proposal waits this many days, the rulers of the layer above may rule on it too'),
};

export const PolicyFieldsSchema = z.object(FIELDS).strict();
export type PolicyFields = z.output<typeof PolicyFieldsSchema>;

/** What work gets an item in a space (VAN-3201): every new feature, or every change. */
export const WORK_RULES = ['features', 'all'] as const;
export type WorkRule = (typeof WORK_RULES)[number];

export const PolicySchema = z
  .object({
    ...FIELDS,
    lines: PolicyFieldsSchema.optional().describe('The same fields for a record that sets or changes a position in a standard'),
    work: z.enum(WORK_RULES).optional().describe('What work gets an item: features, where every new feature has one and a quick fix names its feature; or all, where every change has one'),
    locked: z.boolean().optional().describe('Every layer under this one takes its policy and sets none of its own'),
  })
  .strict();
export type Policy = z.output<typeof PolicySchema>;

export const FIELD_NAMES = ['rulers', 'needs', 'separate', 'agents', 'escalate_days'] as const;
export type FieldName = (typeof FIELD_NAMES)[number];
