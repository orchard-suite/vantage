/**
 * Why an approval was asked, part by part, as the catalog writes it in a
 * record's `reason_parts` (VAN-5013): a line of its own, an input of one
 * line, a value of several lines kept as given, or what a run plans to
 * change, thing by thing. A record without them says why only in its
 * Markdown `reason`.
 */
import { z } from 'zod';

/** What happens to one thing, riskiest first: the order every count and list is in. */
export const PLANNED_ACTS = ['remove', 'replace', 'change', 'add', 'import'] as const;
export type PlannedAct = (typeof PLANNED_ACTS)[number];

const PartSchema = z.object({ name: z.string(), how: z.enum(['added', 'removed', 'changed', 'later', 'replaces']).optional() });
const ItemSchema = z.object({ act: z.enum(PLANNED_ACTS), kind: z.string().optional(), name: z.string(), parts: z.array(PartSchema).optional() });
const PlannedSchema = z.object({ items: z.array(ItemSchema) });
const ReasonPartSchema = z.union([
  z.string(),
  z.object({ title: z.string(), value: z.string() }),
  z.object({ title: z.string(), text: z.string() }),
  z.object({ title: z.string(), planned: PlannedSchema }),
]);

export type Planned = z.output<typeof PlannedSchema>;
export type PlannedItem = z.output<typeof ItemSchema>;
export type ReasonPart = z.output<typeof ReasonPartSchema>;

/** The parts a record carries, or nothing when it carries none or they are not in this shape. */
export function reasonPartsOf(value: unknown): readonly ReasonPart[] | undefined {
  const got = z.array(ReasonPartSchema).safeParse(value);
  return got.success && got.data.length ? got.data : undefined;
}
