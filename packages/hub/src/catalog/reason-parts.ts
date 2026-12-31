/**
 * Why an approval was asked, part by part, as the catalog writes it in a
 * record's `reason_parts` (VAN-5013): a line of its own, an input of one
 * line, a value of several lines kept as given, or what a run plans to
 * change, thing by thing. A record without them says why only in its
 * Markdown `reason`.
 *
 * A planned thing may say itself in plain words: a title, a picture from the
 * catalog's icon set, what kind of thing it is, who it lets in to do what on
 * what, and the backend's own text of the change. The plan may say where it
 * lands, why it was asked for, and the edits that bring it about, which are
 * its cause and never counted as changes. Every one of those is kept, so the card can say the plan as a person
 * would; a plan without them still reads by its names.
 */
import { z } from 'zod';

/** What happens to one thing, riskiest first: the order every count and list is in. */
export const PLANNED_ACTS = ['remove', 'replace', 'change', 'add', 'import'] as const;
export type PlannedAct = (typeof PLANNED_ACTS)[number];

const PartSchema = z.object({ name: z.string(), how: z.enum(['added', 'removed', 'changed', 'later', 'replaces']).optional(), title: z.string().optional(), was: z.string().optional(), now: z.string().optional() });
/** A thing in plain words; its id where it lives, or why it has no name, shows under its title. */
const ThingSchema = z.object({ title: z.string(), icon: z.string().optional(), about: z.string().optional(), id: z.string().optional(), unnamed: z.string().optional() });
const AccessSchema = z.object({ who: ThingSchema, can: z.string(), on: ThingSchema, in: z.string().optional(), role: z.string().optional(), wide: z.string().optional() });
const ItemSchema = z.object({
  act: z.enum(PLANNED_ACTS),
  kind: z.string().optional(),
  name: z.string(),
  parts: z.array(PartSchema).optional(),
  title: z.string().optional(),
  icon: z.string().optional(),
  about: z.string().optional(),
  detail: z.string().optional(),
  access: AccessSchema.optional(),
  code: z.string().optional(),
});
const EditSchema = z.object({ title: z.string(), says: z.string().optional(), code: z.string().optional() });
export const PlannedSchema = z.object({ items: z.array(ItemSchema), where: z.object({ name: z.string(), live: z.boolean().optional() }).optional(), why: z.string().optional(), edits: z.array(EditSchema).optional() });
const ReasonPartSchema = z.union([
  z.string(),
  z.object({ title: z.string(), value: z.string() }),
  z.object({ title: z.string(), text: z.string() }),
  z.object({ title: z.string(), planned: PlannedSchema }),
]);

export type Planned = z.output<typeof PlannedSchema>;
export type PlannedItem = z.output<typeof ItemSchema>;
export type PlannedThing = z.output<typeof ThingSchema>;
export type ReasonPart = z.output<typeof ReasonPartSchema>;

/** The parts a record carries, or nothing when it carries none or they are not in this shape. */
export function reasonPartsOf(value: unknown): readonly ReasonPart[] | undefined {
  const got = z.array(ReasonPartSchema).safeParse(value);
  return got.success && got.data.length ? got.data : undefined;
}
