/** Things of the catalog a person's calls are told from, read as that person, so the catalog says what they may see. */
import { z } from 'zod';
import { asThey, type Reader } from '../../widgets/panel/orrery.ts';

/** The most rows the catalog answers at once. */
const MOST = 2000;

const RefSchema = z.object({ blueprint: z.string(), key: z.string(), title: z.string().nullish() }).loose();
const ThingSchema = z.object({ blueprint: z.string(), key: z.string(), title: z.string().nullish(), fields: z.record(z.string(), z.unknown()).default({}), relations: z.record(z.string(), z.array(RefSchema).nullish()).default({}) }).loose();
const ListSchema = z.object({ entities: z.array(ThingSchema), total: z.number().default(0) }).loose();

export type Ref = z.output<typeof RefSchema>;
export type Thing = z.output<typeof ThingSchema>;
export type Filter = Readonly<Record<string, unknown>>;

export interface Ask {
  readonly filter?: Filter;
  readonly fields?: readonly string[];
  readonly relations?: readonly string[];
  readonly sort?: string;
  readonly limit?: number;
}

/** The things of a kind that match, with only the parts asked for, and how many match in all. */
export async function thingsOf(r: Reader, kind: string, ask: Ask = {}): Promise<{ readonly things: readonly Thing[]; readonly total: number }> {
  const q = new URLSearchParams({ blueprint: kind, limit: String(ask.limit ?? MOST) });
  if (ask.filter) q.set('filter', JSON.stringify(ask.filter));
  if (ask.fields) q.set('fields', ask.fields.join(','));
  if (ask.relations) q.set('relations', ask.relations.join(','));
  if (ask.sort) q.set('sort', ask.sort);
  const got = ListSchema.parse(await r.call('GET', `/v1/entities?${q}`));
  return { things: got.entities, total: got.total };
}

export async function thingAt(r: Reader, kind: string, key: string): Promise<Thing> {
  return ThingSchema.parse(await r.call('GET', `/v1/entities/${encodeURIComponent(kind)}/${encodeURIComponent(key)}`));
}

export const textAt = (t: Thing, field: string): string | undefined => {
  const v = t.fields[field];
  return typeof v === 'string' && v.trim() ? v : undefined;
};
export const numberAt = (t: Thing, field: string): number | undefined => {
  const v = t.fields[field];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};
export const refsAt = (t: Thing, relation: string | undefined): readonly Ref[] => (relation ? (t.relations[relation] ?? []) : []);

/** A list field's texts. */
export const textsAt = (t: Thing, field: string): readonly string[] => {
  const v = t.fields[field];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
};

/** A colleague by their first name. */
export const firstName = (r: Ref | undefined): string | undefined => r?.title?.trim().split(/\s+/)[0] || undefined;

export const every = (...filters: readonly Filter[]): Filter => (filters.length === 1 ? filters[0]! : { and: filters });
export const some = (...filters: readonly Filter[]): Filter => (filters.length === 1 ? filters[0]! : { or: filters });

/** A stretch of time is not halved below this to read all of it. */
const SHORTEST_MS = 60_000;

/** Everything of a kind in a stretch of time. What the catalog will not hand over at once is read in halves, so nothing is left out of a count. */
export async function between(r: Reader, kind: string, field: string, from: number, to: number, ask: { readonly filter: readonly Filter[]; readonly fields: readonly string[]; readonly relations: readonly string[] }): Promise<readonly Thing[]> {
  const got = await asThey(() => thingsOf(r, kind, { ...ask, filter: every({ field, op: 'gte', value: new Date(from).toISOString() }, { field, op: 'lt', value: new Date(to).toISOString() }, ...ask.filter) }), { things: [], total: 0 });
  if (got.total <= got.things.length || to - from <= SHORTEST_MS) return got.things;
  const half = from + Math.floor((to - from) / 2);
  return (await Promise.all([between(r, kind, field, from, half, ask), between(r, kind, field, half, to, ask)])).flat();
}
