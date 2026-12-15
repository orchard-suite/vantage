/**
 * A catalog action's form as the hub draws it: for an approval's act
 * (VAN-5013) and for a self-service action run from a dashboard (VAN-5058
 * point 8). The hub draws one line, several lines, a switch, and one value
 * of a fixed list. An input it does not draw (an entity or a person to
 * pick, several values, a list worked out from a template, one asked only
 * when the inputs above it match, one that narrows the target or starts
 * from what the target holds) leaves the whole form to the catalog's own
 * page, where every rule of it holds. An input whose value the catalog
 * works out is never asked, so it is left off.
 */
import { z } from 'zod';

export const CatalogInputSchema = z
  .object({
    type: z.string(),
    title: z.string().optional(),
    description: z.string().optional(),
    required: z.boolean().optional(),
    default: z.unknown().optional(),
    values: z.union([z.array(z.string()), z.string()]).optional(),
    many: z.boolean().optional(),
    when: z.unknown().optional(),
    value: z.unknown().optional(),
    narrows: z.string().optional(),
    current: z.string().optional(),
  })
  .loose();

export type CatalogInput = z.output<typeof CatalogInputSchema>;

/** An input the hub draws: one line, several lines, a switch, or one value of a fixed list, with the value it starts from. */
export interface FormField {
  readonly name: string;
  readonly label: string;
  readonly type: 'line' | 'text' | 'check' | 'pick';
  readonly required: boolean;
  readonly hint?: string;
  readonly values?: readonly string[];
  readonly start?: string | boolean;
}

function fieldOf(name: string, def: CatalogInput): FormField | undefined {
  if (def.many || def.when !== undefined || def.narrows !== undefined || def.current !== undefined) return undefined;
  const base = { name, label: def.title ?? name, required: def.required === true, ...(def.description ? { hint: def.description } : {}) };
  const start = typeof def.default === 'string' || typeof def.default === 'boolean' ? { start: def.default } : {};
  if (def.type === 'string') return { ...base, ...start, type: 'line' };
  if (def.type === 'text' || def.type === 'markdown') return { ...base, ...start, type: 'text' };
  if (def.type === 'boolean') return { ...base, ...start, type: 'check', required: false };
  if (def.type === 'enum' && Array.isArray(def.values)) return { ...base, ...start, type: 'pick', values: def.values };
  return undefined;
}

/** The fields of a form the hub draws whole, or undefined when one input is past what it draws. */
export function formOf(inputs: Readonly<Record<string, CatalogInput>>): FormField[] | undefined {
  const fields: FormField[] = [];
  for (const [name, def] of Object.entries(inputs)) {
    // Worked out by the catalog from the inputs above it, never asked.
    if (def.value !== undefined) continue;
    const f = fieldOf(name, def);
    if (!f) return undefined;
    fields.push(f);
  }
  return fields;
}
