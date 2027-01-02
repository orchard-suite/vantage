/**
 * A question that asks for values (ORC-2007 point 3): a fact only the
 * person holds, such as the names a setting needs, asked as fields on one
 * card. Sending the values is their yes, so a person never answers and
 * then approves; the agent that asked writes the values where they belong.
 * The agent door and the hub share these words.
 */
import { z } from 'zod';

export const FIELD_KINDS = ['text', 'lines', 'number', 'email', 'url'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** The most fields one question asks. */
export const FIELDS_MAX = 8;

/** The longest a choice's line or a pick's reason may be: what it does and what it costs, in a sentence or two. */
export const CHOICE_LINE_MAX = 300;
/** A card's title at its longest: one plain line. */
export const HEADER_MAX = 80;
/** What led to a card at its longest: one to three short sentences. */
export const WHY_MAX = 320;
/** What only the next worker needs of a card, at its longest. */
export const DETAIL_MAX = 4000;

/** The longest value one field takes. */
export const FIELD_VALUE_MAX = 2_000;

/** The send button's words when the asker names none. */
export const FIELDS_SEND = 'Send';

export const QuestionFieldSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'a field name is a short lowercase key: recipients, region_name').describe('The key the value comes back under: recipients'),
    label: z.string().min(1).max(80).describe('What the person reads beside the box: "Who gets the weekly report"'),
    kind: z.enum(FIELD_KINDS).optional().describe('text (one line, the default), lines (several lines, such as one address a line), number, email, or url'),
    optional: z.boolean().optional().describe('true when the value may be left empty; every field is required otherwise'),
    hint: z.string().min(1).max(120).optional().describe('A short example shown in the empty box'),
  })
  .strict();
export type QuestionField = z.output<typeof QuestionFieldSchema>;

export const QuestionFieldsSchema = z.array(QuestionFieldSchema).min(1).max(FIELDS_MAX);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One value checked against its field: the fault in words, or nothing when it passes. */
function fault(f: QuestionField, v: string): string | undefined {
  if (v.length > FIELD_VALUE_MAX) return `${f.label} is at most ${FIELD_VALUE_MAX} characters`;
  const kind = f.kind ?? 'text';
  if (kind === 'text' && v.includes('\n')) return `${f.label} is one line`;
  if (kind === 'number' && !/^-?\d+(\.\d+)?$/.test(v)) return `${f.label} is a number`;
  if (kind === 'email' && !EMAIL.test(v)) return `${f.label} is an email address`;
  if (kind === 'url' && !/^https?:\/\/\S+$/.test(v)) return `${f.label} is a link that starts with https://`;
  return undefined;
}

/**
 * The values an answer sends, checked against the question's fields: each
 * required one given, none the question does not ask, and each of its kind.
 * Answers the values trimmed, without the empty ones, or the faults in words.
 */
export function fieldValues(fields: readonly QuestionField[], sent: Readonly<Record<string, string>>): { readonly values: Record<string, string> } | { readonly faults: readonly string[] } {
  const faults: string[] = [];
  const names = new Set(fields.map((f) => f.name));
  for (const k of Object.keys(sent)) if (!names.has(k)) faults.push(`the question asks no ${k}`);
  const values: Record<string, string> = {};
  for (const f of fields) {
    const v = (sent[f.name] ?? '').trim();
    if (!v) {
      if (!f.optional) faults.push(`${f.label} is needed`);
      continue;
    }
    const bad = fault(f, v);
    if (bad) faults.push(bad);
    else values[f.name] = v;
  }
  return faults.length ? { faults } : { values };
}

/** The values as one line an agent reads: each label and its value. */
export const valuesLine = (fields: readonly QuestionField[] | undefined, values: Readonly<Record<string, string>>): string =>
  Object.entries(values)
    .map(([k, v]) => `${fields?.find((f) => f.name === k)?.label ?? k} (${k}): ${v.replace(/\n/g, '; ')}`)
    .join('. ');
