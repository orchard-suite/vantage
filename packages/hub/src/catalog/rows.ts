/**
 * One kind's entities read from the catalog as rows of values, cut by the
 * catalog itself. The catalog's query reads a source's `clauses` and passes
 * over any key it does not know, so a cut sent under another name would
 * answer every entity of the kind. A column a kind does not hold is left
 * out of the answer, so each value is placed by its column's own id.
 */
import { z } from 'zod';

/** One condition, as the catalog's query keeps it. A relation's `where` reads what it reaches. */
export interface Clause {
  readonly field: string;
  readonly op: 'eq' | 'neq' | 'in' | 'contains' | 'exists';
  readonly value: string;
  readonly where?: readonly Clause[];
}

/** The most rows one shaped answer holds. */
export const MOST_ROWS = 2000;

/** The field is one of these. */
export const among = (field: string, keys: readonly string[]): Clause => ({ field, op: 'in', value: JSON.stringify(keys) });
/** The relation reaches this key. */
export const reaches = (relation: string, key: string): Clause => ({ field: `r:${relation}`, op: 'eq', value: key });
/** The relation reaches something that meets these. */
export const reachesOne = (relation: string, where: readonly Clause[]): Clause => ({ field: `r:${relation}`, op: 'exists', value: '', where });

type Call = (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<unknown>;

const Answer = z
  .object({
    columns: z.array(z.object({ id: z.string() }).loose()).optional(),
    rows: z.array(z.object({ key: z.string(), values: z.array(z.unknown()) }).loose()),
    groups: z.array(z.object({ value: z.unknown(), count: z.number() }).loose()).optional(),
  })
  .loose();

const ask = async (call: Call, kind: string, clauses: readonly Clause[], columns: readonly string[], more: { readonly limit: number; readonly group?: string }): Promise<z.infer<typeof Answer>> =>
  Answer.parse(await call('POST', `/v1/query?shaped=true&limit=${more.limit}`, { sources: [{ blueprint: kind, clauses }], columns, ...(more.group ? { view: { group: [more.group] } } : {}) }));

/** The kind's entities that meet every clause, each a value for each column asked for; a column the kind does not hold is undefined. */
export async function rowsOf(call: Call, kind: string, clauses: readonly Clause[], columns: readonly string[], limit = MOST_ROWS): Promise<readonly (readonly unknown[])[]> {
  const got = await ask(call, kind, clauses, columns, { limit });
  const at = got.columns ? columns.map((c) => got.columns!.findIndex((x) => x.id === c)) : columns.map((_, i) => i);
  return got.rows.map((r) => at.map((i) => (i < 0 ? undefined : r.values[i])));
}

/** How many of the kind's entities hold each value of one field. */
export async function countsBy(call: Call, kind: string, field: string): Promise<readonly { readonly value: unknown; readonly count: number }[]> {
  const got = await ask(call, kind, [{ field, op: 'exists', value: '' }], [field], { limit: 1, group: field });
  return (got.groups ?? []).map((g) => ({ value: g.value, count: g.count }));
}
