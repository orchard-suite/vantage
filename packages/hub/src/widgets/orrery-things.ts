/**
 * The things of one kind in Orrery, as a blank in a prompt offers them
 * (VAN-5099): the first few that match, each with its name and its link,
 * read as the reader through the catalog's `for=` (ORY-5021), so nobody is
 * offered a thing Orrery would not show them.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { entityPage, readerFor } from './panel/orrery.ts';

/** One thing a blank offers. */
export interface OrreryThing {
  /** As `blueprint:key`. */
  readonly id: string;
  readonly title: string;
  /** Where it lives, else its page in Orrery. */
  readonly link?: string;
}

/** What Orrery answered. */
export interface OrreryThings {
  /** The first few by name, those named exactly as asked before the rest. */
  readonly things: readonly OrreryThing[];
  /** How many match in all. */
  readonly total: number;
  /** How many are named exactly as asked; absent when nothing was asked, or when more match than were read and none of those is. */
  readonly exact?: number;
}

/** How many a blank offers at once. */
const OFFERED = 6;
/** How many are read to find one named exactly as asked. */
const READ = 200;

const Found = z.object({ entities: z.array(z.object({ key: z.string(), title: z.string().nullish(), fields: z.object({ url: z.unknown() }).partial().loose().default({}) }).loose()), total: z.number() }).loose();

const webLink = (v: unknown): string | undefined => (typeof v === 'string' && /^https?:\/\/\S+$/.test(v) ? v : undefined);

const folded = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The things of `kind` with every word of `q` in their name, by name; only
 * those linked to `within`, a `blueprint:key`, when it is given. The words
 * are looked for in the name alone: a key or an address often holds its
 * account's name, which every thing there would match.
 */
export async function orreryThings(ctx: AppContext, p: Principal, kind: string, q: string, within?: string): Promise<OrreryThings> {
  const r = await readerFor(ctx, p);
  if (!r) throw new HttpError(404, 'this hub reads no catalog');
  const name = folded(q);
  const only = [...(name ? name.split(' ').map((value) => ({ field: '$title', op: 'contains', value })) : []), ...(within ? [{ relatedTo: within }] : [])];
  const ask = new URLSearchParams({ blueprint: kind, limit: `${name ? READ : OFFERED}`, fields: 'url', sort: 'title' });
  if (only.length) ask.set('filter', JSON.stringify({ and: only }));
  const got = Found.parse(await r.call('GET', `/v1/entities?${ask}`));
  const things = got.entities.map((e): OrreryThing => {
    const link = webLink(e.fields.url) ?? entityPage(r, kind, e.key);
    return { id: `${kind}:${e.key}`, title: e.title || e.key, ...(link ? { link } : {}) };
  });
  const exact = name ? things.filter((t) => folded(t.title) === name) : [];
  const known = name && (exact.length || got.total <= things.length);
  return { things: [...exact, ...things.filter((t) => !exact.includes(t))].slice(0, OFFERED), total: got.total, ...(known ? { exact: exact.length } : {}) };
}
