/**
 * The fields of a page (VAN-3046): what it says about itself beside its
 * words. The template a page was made from defines them, and so does the
 * template of the folder it sits in; the page holds a value for each. Pure,
 * so the check, the hub, and the page in the browser read them the same way.
 */
import type { FieldValue, PageField } from './schema-template.ts';

/** The fields a page carries: its own template's first, then what its folder's adds. */
export function fieldsOf(own: readonly PageField[] | undefined, folder: readonly PageField[] | undefined): PageField[] {
  const out = [...(own ?? [])];
  for (const f of folder ?? []) if (!out.some((x) => x.id === f.id)) out.push(f);
  return out;
}

/** A value as the list of what it names, blank ones left out. */
export const valuesOf = (v: FieldValue | null | undefined): string[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [String(v)]).map((x) => x.trim()).filter(Boolean);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

/** Whether a day is one on the calendar: 2026-02-30 is not. */
const isDay = (v: string): boolean => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** What is wrong with a field's value, as the end of a sentence that starts with its name; undefined when it reads. */
export function fieldProblem(field: PageField, value: FieldValue | null | undefined): string | undefined {
  const all = valuesOf(value);
  if (field.type === 'owner') return value === undefined || value === null ? undefined : 'is who keeps the page, so a page does not write it';
  if (!all.length) return undefined;
  if (field.type === 'person') {
    const bad = all.find((v) => !EMAIL.test(v));
    return bad === undefined ? undefined : `names a person by email, and ${bad} is none`;
  }
  if (field.type === 'link') return undefined;
  if (all.length > 1) return 'holds one value';
  if (field.type === 'date') return isDay(all[0]!) ? undefined : `is a day, written YYYY-MM-DD, and ${all[0]} is not`;
  if (field.type === 'choice' && !field.choices?.includes(all[0]!)) return `is one of ${field.choices?.join(', ') ?? 'no choices, since its template lists none'}, and ${all[0]} is not`;
  return undefined;
}
