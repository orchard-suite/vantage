/**
 * What the estate's shed hands a person or a builder beside their tools:
 * their layers of instructions, broadest first, and the persona they start
 * from. The shed is the one manifest of both, and Toolshed answers them
 * from the same entries it answers their packs from, so what an agent
 * reads and what it holds never disagree. The layers' text is the hub's.
 *
 * The hub keeps the last answer for each: an hour Toolshed is away, or
 * cannot read who is in a group, never takes a layer from anyone. A
 * process of the hub with no Toolshed in its settings reads what the others
 * kept, so one hub never has two answers to who a builder is.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import type { HeldPack } from './packs.ts';

/** An entry of the shed someone holds. */
export interface HandedEntry {
  readonly pack: string;
  readonly ring: string;
  /** The entry under it that hands it them, where they hold it from below. */
  readonly through?: string;
  /** The entry it sits under; none is the organization. */
  readonly above?: string;
  readonly layer?: string;
  readonly persona?: string;
}

/** What someone is handed. */
export interface Handed {
  readonly entries: readonly HandedEntry[];
  /** The names of their layers, in the order they are read. */
  readonly layers: readonly string[];
  readonly persona?: string;
  /** The builder asked for, as the shed declares it. */
  readonly builder?: { readonly name: string; readonly template: string; readonly entry: string };
  /** Set while the shed names no layers: each is guessed from a pack's name, so one with no text says nothing. */
  readonly byName?: true;
  /** Set where Toolshed did not say now: when it last did. */
  readonly since?: string;
}

/** Whom the shed hands to: a person, by the id and address they sign in with, or a builder, by its name. */
export type HandedTo = { readonly userId: string } | { readonly builder: string };

const NOTHING: Handed = { entries: [], layers: [] };
const WAIT_MS = 5000;

interface Answer {
  readonly packs?: readonly HeldPack[];
  readonly entries?: readonly HandedEntry[];
  /** Null while no entry of the shed names a layer; absent from a Toolshed that reads none. */
  readonly layers?: readonly string[] | null;
  readonly persona?: string;
  readonly builder?: { readonly name: string; readonly template: string; readonly entry: string };
  /** Why the entries are left out. */
  readonly unread?: string;
}

const entry = ({ pack, ring, through, above, layer, persona }: HandedEntry): HandedEntry => ({ pack, ring, ...(through ? { through } : {}), ...(above ? { above } : {}), ...(layer ? { layer } : {}), ...(persona ? { persona } : {}) });

/** One read of Toolshed; undefined for one it does not hold. */
async function ask<T>(ctx: Pick<AppContext, 'config' | 'fetch'>, path: string): Promise<T | undefined> {
  const res = await ctx.fetch(`${ctx.config.TOOLSHED_URL!.replace(/\/$/, '')}/v1/${path}`, { headers: { authorization: `Bearer ${ctx.config.TOOLSHED_TOKEN}` }, signal: AbortSignal.timeout(WAIT_MS) });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`Toolshed answered ${res.status}`);
  return (await res.json()) as T;
}

/** What Toolshed says now; undefined for a builder no entry declares. */
async function told(ctx: AppContext, path: string): Promise<Handed | undefined> {
  const a = await ask<Answer>(ctx, `${path}/packs?target=session`);
  if (!a) return undefined;
  if (a.unread) throw new Error(a.unread);
  const more = { ...(a.persona ? { persona: a.persona } : {}), ...(a.builder ? { builder: { name: a.builder.name, template: a.builder.template, entry: a.builder.entry } } : {}) };
  if (a.layers) return { entries: (a.entries ?? []).map(entry), layers: a.layers, ...more };
  // The shed names no layers yet, so each one reaches whoever holds the pack of its name, on any machine, as it did before the shed could say.
  const packs = a.entries ?? [...(a.packs ?? []), ...((await ask<Answer>(ctx, `${path}/packs?target=laptop`))?.packs ?? [])];
  const entries = [...new Map(packs.map((k) => [k.pack, entry({ ...k, layer: k.pack })])).values()].sort((x, y) => x.pack.localeCompare(y.pack));
  return { entries, layers: entries.map((k) => k.pack), byName: true, ...more };
}

/** What the shed hands someone, as Toolshed says now, else as it last said; undefined for a builder it does not declare. */
export async function handed(ctx: AppContext, orgId: string, to: HandedTo): Promise<Handed | undefined> {
  const none = 'builder' in to ? undefined : NOTHING;
  if (!ctx.config.TOOLSHED_URL || !ctx.config.TOOLSHED_TOKEN) return (await lastHanded(ctx, orgId, to)) ?? none;
  const who = keyOf(to);
  let path: string;
  if ('builder' in to) path = `builders/${encodeURIComponent(to.builder)}`;
  else {
    const email = (await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [to.userId]))?.email;
    if (!email) return NOTHING;
    path = `people/${encodeURIComponent(email)}`;
  }
  try {
    const now = await told(ctx, path);
    if (now) await ctx.db.query('insert into handed_out (org_id, who, answer) values ($1, $2, $3) on conflict (org_id, who) do update set answer = excluded.answer, at = now()', [orgId, who, JSON.stringify(now)]);
    return now ?? none;
  } catch (err) {
    const last = await lastHanded(ctx, orgId, to);
    ctx.log.warn('toolshed.handed.unread', { who, error: err instanceof Error ? err.message : String(err), since: last?.since ?? null });
    return last ?? none;
  }
}

/** What the shed hands a person: nothing where the hub never read a Toolshed. */
export const personHanded = async (ctx: AppContext, orgId: string, userId: string): Promise<Handed> => (await handed(ctx, orgId, { userId })) ?? NOTHING;

const keyOf = (to: HandedTo): string => ('builder' in to ? `builder:${to.builder}` : `user:${to.userId}`);

/** What Toolshed last said, with when; undefined when it never has. */
export async function lastHanded(ctx: Pick<AppContext, 'db'>, orgId: string, to: HandedTo): Promise<Handed | undefined> {
  const row = await maybe<{ answer: Handed; at: Date }>(ctx.db, 'select answer, at from handed_out where org_id = $1 and who = $2', [orgId, keyOf(to)]);
  return row ? { ...row.answer, since: row.at.toISOString() } : undefined;
}

/** A builder an entry of the shed declares. */
export interface ShedBuilder {
  readonly name: string;
  /** The agent template it runs on. */
  readonly template: string;
  readonly persona?: string;
}

/** One entry of the shed in outline: where it sits, and what it hands out beside its tools, whoever holds it. */
export interface ShedEntry {
  readonly name: string;
  /** What people read for its name, where the shed says one. */
  readonly title?: string;
  /** The unit of the org chart it stands for. */
  readonly unit: string;
  /** Every entry it sits under, broadest first. */
  readonly above: readonly string[];
  readonly layer?: string;
  readonly persona?: string;
  readonly builders: readonly ShedBuilder[];
}

/** How long the outline as last read stands: it changes with a landing, and no page is held for it. */
const OUTLINE_MS = 60_000;
const held = new Map<string, { readonly at: number; readonly entries: Promise<readonly ShedEntry[]> }>();
const OUTLINE = 'entries';

/** Every entry of the shed as the hub last read it, for a write that cannot wait on Toolshed. */
export async function keptEntries(db: Db, orgId: string): Promise<readonly ShedEntry[]> {
  return (await maybe<{ answer: readonly ShedEntry[] }>(db, 'select answer from handed_out where org_id = $1 and who = $2', [orgId, OUTLINE]))?.answer ?? [];
}

/** Every entry of the shed: the last ones the hub read where it does not answer now, or this process reads none; none where the hub never read one. */
export async function shedEntries(ctx: Pick<AppContext, 'config' | 'fetch' | 'log' | 'db'>, orgId: string, now = Date.now()): Promise<readonly ShedEntry[]> {
  const url = ctx.config.TOOLSHED_URL;
  if (!url || !ctx.config.TOOLSHED_TOKEN) return keptEntries(ctx.db, orgId);
  const at = `${url} ${orgId}`;
  const has = held.get(at);
  if (has && now - has.at < OUTLINE_MS) return has.entries;
  const entries = (async () => {
    try {
      // A Toolshed that has no outline declares no builders either.
      const said = ((await ask<{ entries?: readonly ShedEntry[] }>(ctx, OUTLINE))?.entries ?? []).map((e) => ({ ...e, above: e.above ?? [], builders: e.builders ?? [] }));
      await ctx.db.query('insert into handed_out (org_id, who, answer) values ($1, $2, $3) on conflict (org_id, who) do update set answer = excluded.answer, at = now()', [orgId, OUTLINE, JSON.stringify(said)]);
      return said;
    } catch (err) {
      ctx.log.warn('toolshed.entries.unread', { error: err instanceof Error ? err.message : String(err) });
      return keptEntries(ctx.db, orgId);
    }
  })();
  held.set(at, { at: now, entries });
  return entries;
}

/** What an entry hands whoever holds it alone: its own layer after those of every entry it sits under. Undefined for one the shed does not have. */
export async function entryHanded(ctx: Pick<AppContext, 'config' | 'fetch' | 'log' | 'db'>, orgId: string, name: string): Promise<Handed | undefined> {
  const all = new Map((await shedEntries(ctx, orgId)).map((e) => [e.name, e]));
  const at = all.get(name);
  if (!at) return undefined;
  const line = [...at.above, name].flatMap((n) => all.get(n) ?? []);
  return { entries: line.map((e) => ({ pack: e.name, ring: '', ...(e.name === name ? {} : { through: name }), ...(e.above.length ? { above: e.above.at(-1)! } : {}), ...(e.layer ? { layer: e.layer } : {}) })), layers: line.flatMap((e) => (e.layer ? [e.layer] : [])), ...(at.persona ? { persona: at.persona } : {}) };
}
