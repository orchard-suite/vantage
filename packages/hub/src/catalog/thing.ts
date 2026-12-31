/**
 * One thing of the estate's catalog as its page on the hub shows it
 * (VAN-3222): its facts, what it is tied to, and its history. The catalog
 * is asked each time, as the person who reads (ORC-1012), and the answer is
 * drawn and forgotten: no table, index, or memory of the hub holds a fact
 * of it. The catalog says what the reader sees; a thing it does not show
 * them has no page. Every kind of thing is drawn the same way, from what
 * its own blueprint says of its fields, so no word of a business is here.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { cellText } from '../widgets/panel/frame.ts';
import { blueprintOf, entityPage, readerFor, type Reader } from '../widgets/panel/orrery.ts';
import { aboutThing, thingHref, type ThingRef } from '../tracking/thing-ref.ts';
import { capital } from '../guide/subject-words.ts';
import { PREFIX } from './kinds-base.ts';

/** The most of a list field said in full, the most characters of a text, and the most linked things named for each tie. */
const LIST_SAID = 6;
const TEXT_SAID = 400;
const LINKS_SAID = 6;

/** Fields the page leaves to the catalog's own page: they are drawn there, and are no line of words. */
const DRAWN_THERE = new Set(['object', 'trend', 'openapi', 'secretRef', 'healthcheck']);

const RefSchema = z.object({ blueprint: z.string(), key: z.string() }).loose();
const TieSchema = z.object({ relation: z.string(), declaredOn: z.string().optional(), target: RefSchema, targetTitle: z.string().nullish(), title: z.string().nullish() }).loose();
const ChangeSchema = z.object({ at: z.string(), kind: z.string(), source: z.string().nullish(), actor: z.string().nullish(), detail: z.record(z.string(), z.unknown()).nullish() }).loose();
const EntitySchema = z
  .object({
    blueprint: z.string(),
    key: z.string(),
    title: z.string().nullish(),
    state: z.string().nullish(),
    fields: z.record(z.string(), z.unknown()).default({}),
    status: z.object({ level: z.string(), reasons: z.array(z.string()).default([]) }).loose().nullish().catch(undefined),
    incomingCount: z.record(z.string(), z.number()).nullish().catch(undefined),
    outgoing: z.array(TieSchema).default([]),
    incoming: z.array(TieSchema).default([]),
    changes: z.array(ChangeSchema).default([]),
  })
  .loose();

/** The most changes the catalog answers with a thing. */
const CHANGES_ANSWERED = 50;

/** One fact, as the catalog holds it now. */
export interface ThingFact {
  readonly id: string;
  readonly label: string;
  readonly text: string;
  /** For a web address or a mail address: where it opens. */
  readonly href?: string;
  /** For a moment: when, for the page to say in the reader's own time. */
  readonly at?: string;
}

/** The things one tie leads to. */
export interface ThingTie {
  readonly label: string;
  readonly things: readonly { readonly title: string; readonly href: string }[];
  /** How many more there are than the ones named. */
  readonly more: number;
}

/** What happened to it, newest first; the same change made again and again is one entry. */
export interface ThingChange {
  readonly at: string;
  readonly what: string;
  readonly by?: string;
  /** The first of a run of the same change, and how many times it was made. */
  readonly since?: string;
  readonly times?: number;
}

export interface CatalogThing extends ThingRef {
  readonly title: string;
  readonly kindTitle: string;
  readonly href: string;
  /** Its page in the catalog itself. */
  readonly page?: string;
  readonly health?: { readonly level: 'green' | 'amber' | 'red'; readonly reasons: readonly string[] };
  /** The catalog no longer finds it where it came from. */
  readonly missing?: true;
  readonly facts: readonly ThingFact[];
  /** How many more facts the catalog's own page draws. */
  readonly drawnThere: number;
  readonly ties: readonly ThingTie[];
  readonly history: readonly ThingChange[];
  /** The catalog holds changes older than the ones here. */
  readonly older?: true;
}

/** A thing's title and kind, for a link to its page. */
export type ThingName = Pick<CatalogThing, 'kind' | 'key' | 'title' | 'kindTitle' | 'href'>;

const NONE = 'there is no such thing in the catalog, or you may not see it there';

/** Reads as the person; undefined answers become the one refusal, so a page never tells a hidden thing from one that is not there. */
async function asReader<T>(ctx: AppContext, p: Principal, read: (r: Reader) => Promise<T>): Promise<T> {
  const r = await readerFor(ctx, p);
  if (!r) throw new HttpError(404, 'this hub reads no catalog, so it has no page for a thing of one');
  const log = ctx.log.child({ task: 'catalog.thing' });
  try {
    return await read(r);
  } catch (err) {
    const said = err instanceof Error ? err.message : String(err);
    if (err instanceof HttpError && err.status === 404) throw new HttpError(404, NONE);
    log.warn('catalog.thing.failed', { error: said, ...(err instanceof HttpError ? { status: err.status } : {}) });
    if (err instanceof HttpError && err.status === 403) throw new HttpError(404, NONE);
    throw new HttpError(502, 'The catalog did not answer, so this page has nothing to show. Try again in a minute.');
  }
}

const entityOf = async (r: Reader, t: ThingRef): Promise<z.output<typeof EntitySchema>> => EntitySchema.parse(await r.call('GET', `/v1/entities/${encodeURIComponent(t.kind)}/${encodeURIComponent(t.key)}`));

/** The thing as its reader sees it now. */
export async function catalogThing(ctx: AppContext, p: Principal, t: ThingRef): Promise<CatalogThing> {
  return asReader(ctx, p, async (r) => {
    const [e, bp] = await Promise.all([entityOf(r, t), blueprintOf(r, t.kind)]);
    return thingShown(e, bp, entityPage(r, t.kind, t.key));
  });
}

/** Its name alone, for a link on an item's page: asked by the page as its reader, never kept with the link. */
export async function thingName(ctx: AppContext, p: Principal, t: ThingRef): Promise<ThingName> {
  return asReader(ctx, p, async (r) => {
    const [e, bp] = await Promise.all([entityOf(r, t), blueprintOf(r, t.kind)]);
    return nameOf(e, bp.title);
  });
}

const nameOf = (e: { readonly blueprint: string; readonly key: string; readonly title?: string | null | undefined }, kindTitle: string): ThingName => ({ kind: e.blueprint, key: e.key, title: e.title || e.key, kindTitle, href: thingHref({ kind: e.blueprint, key: e.key }) });

/** The most things one search names. */
const FOUND = 8;
const FoundSchema = z.object({ named: z.array(z.object({ entity: z.object({ blueprint: z.string(), key: z.string(), title: z.string().nullish() }).loose() }).loose()).default([]) }).loose();

/** The things a person's words find, closest first, each with the target an `about` link takes. What the hub itself pushed is no thing to be about. */
export async function findThings(ctx: AppContext, p: Principal, words: string): Promise<(ThingName & { readonly about: string })[]> {
  return asReader(ctx, p, async (r) => {
    const found = FoundSchema.parse(await r.call('GET', `/v1/find?q=${encodeURIComponent(words)}&limit=${FOUND * 2}`)).named.map((n) => n.entity).filter((e) => !e.blueprint.startsWith(PREFIX)).slice(0, FOUND);
    const kinds = new Map(await Promise.all([...new Set(found.map((e) => e.blueprint))].map(async (k) => [k, (await blueprintOf(r, k)).title] as const)));
    return found.map((e) => ({ ...nameOf(e, kinds.get(e.blueprint) ?? e.blueprint), about: aboutThing({ kind: e.blueprint, key: e.key }) }));
  });
}

type Blueprint = Awaited<ReturnType<typeof blueprintOf>>;

/** The catalog's answer as the page draws it. */
export function thingShown(e: z.output<typeof EntitySchema>, bp: Blueprint, page?: string): CatalogThing {
  const ref = { kind: e.blueprint, key: e.key };
  const said = bp.fields.flatMap((f) => (f.id === 'title' || DRAWN_THERE.has(f.type) ? [] : factOf(f, e.fields[f.id]) ?? []));
  const level = e.status?.level;
  return {
    ...ref,
    title: e.title || e.key,
    kindTitle: bp.title,
    href: thingHref(ref),
    ...(page ? { page } : {}),
    ...(level === 'green' || level === 'amber' || level === 'red' ? { health: { level, reasons: e.status?.reasons ?? [] } } : {}),
    ...(e.state === 'missing' ? { missing: true as const } : {}),
    facts: said,
    drawnThere: bp.fields.filter((f) => DRAWN_THERE.has(f.type) && !empty(e.fields[f.id])).length,
    ties: tiesOf(e),
    history: historyOf(e.changes, new Map(bp.fields.map((f) => [f.id, f.title]))),
    ...(e.changes.length >= CHANGES_ANSWERED ? { older: true as const } : {}),
  };
}

const empty = (v: unknown): boolean => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** A name as a label. One the catalog never titled is its id, said in words. */
const labelOf = (id: string, title?: string | null): string => (title && title !== id ? title : capital(id.replace(/_/g, ' ')));

const LIGHT_SAID: Readonly<Record<string, string>> = { on_track: 'On track', look: 'Worth a look', off_track: 'Off track' };

const cut = (s: string): string => (s.length > TEXT_SAID ? `${s.slice(0, TEXT_SAID - 3).trimEnd()}...` : s);

/** One field as a line of words, by its type; undefined for one the thing leaves empty. */
function factOf(f: Blueprint['fields'][number], v: unknown): ThingFact | undefined {
  if (empty(v)) return undefined;
  const line = { id: f.id, label: labelOf(f.id, f.title) };
  if (f.type === 'light') return { ...line, text: LIGHT_SAID[String(v)] ?? String(v) };
  if ((f.type === 'datetime' || f.type === 'date') && typeof v === 'string') return Number.isNaN(Date.parse(v)) ? { ...line, text: v } : { ...line, text: v, ...(f.type === 'datetime' ? { at: new Date(v).toISOString() } : {}) };
  const list = Array.isArray(v) ? v : [v];
  const words = list.map((x) => cellText(x, f.money).replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!words.length) return undefined;
  const text = cut(`${words.slice(0, LIST_SAID).join(', ')}${words.length > LIST_SAID ? ` and ${words.length - LIST_SAID} more` : ''}`);
  const one = words.length === 1 ? words[0]! : undefined;
  const href = one && f.type === 'url' && /^https?:\/\//.test(one) ? one : one && f.type === 'email' && one.includes('@') ? `mailto:${one}` : undefined;
  return { ...line, text, ...(href ? { href } : {}) };
}

/** What it is tied to, in both directions, by what each tie is called. What the hub itself pushed is left out: the page lists the items as the hub holds them. */
function tiesOf(e: z.output<typeof EntitySchema>): ThingTie[] {
  const by = new Map<string, { things: Map<string, { title: string; href: string }>; count: number }>();
  const put = (id: string, label: string, t: z.output<typeof TieSchema>, count?: number): void => {
    const at = by.get(`${id}\n${label}`) ?? { things: new Map(), count: 0 };
    const ref = { kind: t.target.blueprint, key: t.target.key };
    const href = thingHref(ref);
    at.things.set(href, { title: t.targetTitle || t.target.key, href });
    at.count = Math.max(count ?? 0, at.things.size);
    by.set(`${id}\n${label}`, at);
  };
  for (const t of e.outgoing) if (!t.target.blueprint.startsWith(PREFIX)) put(`out ${t.relation}`, labelOf(t.relation, t.title), t);
  for (const t of e.incoming) if (!t.target.blueprint.startsWith(PREFIX)) put(`in ${t.declaredOn}.${t.relation}`, labelOf(t.relation, t.title), t, e.incomingCount?.[`${t.declaredOn}.${t.relation}`]);
  return [...by].map(([id, x]) => {
    const things = [...x.things.values()].slice(0, LINKS_SAID);
    return { label: id.slice(id.indexOf('\n') + 1), things, more: Math.max(0, x.count - things.length) };
  });
}

const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The most fields one change names. */
const FIELDS_SAID = 5;

/** One change in words. The catalog says which facts changed, never what they were. */
function changeText(c: z.output<typeof ChangeSchema>, titles: ReadonlyMap<string, string>): string {
  const d = c.detail ?? {};
  switch (c.kind) {
    case 'entity.created':
      return 'Added to the catalog';
    case 'entity.deleted':
      return 'Taken out of the catalog';
    case 'entity.restored':
      return 'Found again';
    case 'entity.missing':
      return 'No longer found where it came from';
    case 'entity.merged':
      return 'Joined with another record of the same thing';
    case 'entity.light': {
      const field = typeof d['field'] === 'string' ? labelOf(d['field'], titles.get(d['field'])) : 'A limit';
      const [from, to] = [LIGHT_SAID[String(d['from'])], LIGHT_SAID[String(d['to'])]];
      return `${field}${from && to ? ` went from ${from.toLowerCase()} to ${to.toLowerCase()}` : ' changed'}`;
    }
    case 'entity.updated': {
      const said = [...names(d['fields']), ...names(d['relations'])].map((f) => titles.get(f) ?? f.replace(/_/g, ' '));
      if (!said.length) return 'Updated';
      const shown = said.slice(0, FIELDS_SAID);
      const rest = said.length - shown.length;
      return `Changed ${rest ? `${shown.join(', ')} and ${rest} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0]}`;
    }
    default: {
      const word = c.kind.slice(c.kind.lastIndexOf('.') + 1).replace(/[_-]/g, ' ');
      return word ? capital(word) : 'Changed';
    }
  }
}

/** Its changes, newest first. A source that writes the same facts each hour makes one entry of the run, never a page of them. */
export function historyOf(changes: readonly z.output<typeof ChangeSchema>[], titles: ReadonlyMap<string, string>): ThingChange[] {
  const out: { at: string; what: string; by?: string; since?: string; times?: number }[] = [];
  for (const c of changes) {
    const what = changeText(c, titles);
    const by = c.actor || c.source || undefined;
    const last = out.at(-1);
    if (last && last.what === what && last.by === by) {
      last.since = c.at;
      last.times = (last.times ?? 1) + 1;
    } else out.push({ at: c.at, what, ...(by ? { by } : {}) });
  }
  return out;
}
