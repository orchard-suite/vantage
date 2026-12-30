/**
 * What every person holds, as the estate's Toolshed answers it now
 * (ORC-0080 point 3): the admins' one page reads it for everybody at once
 * (VAN-5048), and gives and takes a tool through it. Vantage keeps no copy
 * in its database. A read is held in this process for some minutes, served
 * while the next one runs. A change made here reaches the Toolshed once the
 * estate delivers its file, so until then it is laid over what is read.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { mailOf, type People } from '../shared/facts.ts';

const FRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;
/** Reading everybody asks the estate's directory about each of them. */
const TIMEOUT_MS = 30_000;
/** How long a page waits for the first read before it says it is still coming. */
const PATIENCE_MS = 1500;
/** The most people the Toolshed answers for in one call. */
const AT_ONCE = 2000;

const Packs = z.array(z.object({ pack: z.string(), ring: z.string() })).default([]);
const HoldingsSchema = z.object({
  shedDigest: z.string().default(''),
  changes: z.boolean().default(false),
  people: z.array(
    z.object({
      person: z.string(),
      laptop: Packs,
      session: Packs,
      taken: z.object({ tools: z.array(z.string()).nullish(), shelf: z.array(z.string()).nullish() }).nullish(),
      error: z.string().optional(),
    }),
  ),
});
const ShedSchema = z.object({
  tools: z.array(z.object({ name: z.string(), kind: z.string(), version: z.string().optional() })).nullish(),
  packs: z
    .array(
      z.object({
        name: z.string(),
        tools: z.array(z.string()).nullish(),
        rings: z.array(z.object({ name: z.string(), people: z.array(z.string()).nullish(), groups: z.array(z.string()).nullish() })).nullish(),
        shelf: z.array(z.object({ tool: z.string(), level: z.string() })).nullish(),
      }),
    )
    .nullish(),
});
const ChangedSchema = z.object({ changed: z.boolean().optional(), url: z.string().optional(), laptop: z.array(z.string()).nullish() });

/** Where a person has a tool: in Sprout, on their own computer, or both. */
export interface HeldAt {
  readonly sprout: boolean;
  readonly computer: boolean;
}

/** One tool by the name people know it: a plugin, a skill, a program, and an outside tool of one name are one tool. */
export interface ShedTool {
  readonly id: string;
  /** What the Toolshed calls each part of it, as a change names them: `kind/name`. */
  readonly parts: readonly string[];
  /** It is an outside tool a session opens at a level. */
  readonly shelf: boolean;
  /** Each kind's version. */
  readonly versions: readonly { readonly kind: string; readonly version: string }[];
}

const ONE_BY_ONE = new Set(['plugin', 'skill', 'agent', 'mcp_server']);
/** Whether one person is given this part by itself: a program comes with a pack, so only a group is given one. */
export const forAPerson = (part: string): boolean => ONE_BY_ONE.has(part.split('/')[0]!);

export interface PersonHolds {
  /** Each tool they hold, by id. */
  readonly tools: ReadonlyMap<string, HeldAt>;
  /** Each tool a pack for named people or groups gives them, by id: what stays theirs when they leave. */
  readonly named: ReadonlySet<string>;
  /** Why their groups could not be read, so what they hold may be more. */
  readonly error?: string;
}

export interface Holdings {
  readonly tools: ReadonlyMap<string, ShedTool>;
  /** By address, in lower case. */
  readonly people: ReadonlyMap<string, PersonHolds>;
  /** The Toolshed can give and take tools. */
  readonly changes: boolean;
  /** Which shed this was read from. */
  readonly digest: string;
}

export type HoldingsRead =
  | { readonly state: 'off' }
  | { readonly state: 'read'; readonly at: number; readonly holds: Holdings; readonly error?: string }
  /** `coming`: the first read is still running. */
  | { readonly state: 'failed'; readonly error: string; readonly coming?: true };

/** A tool given or taken here, and whose it is, until the estate delivers the shed that says so. */
interface Made {
  readonly at: number;
  readonly digest: string;
  readonly tool: string;
  readonly give: boolean;
  readonly people: readonly string[];
}
/** The longest a change made here is laid over what the Toolshed answers. */
const DELIVERED_MS = 60 * 60_000;

interface Kept {
  who: string;
  made: readonly Made[];
  good?: { readonly at: number; readonly holds: Holdings };
  error?: { readonly at: number; readonly message: string };
  reading?: Promise<void> | undefined;
}
const kept = new WeakMap<AppContext, Kept>();

async function ask(ctx: AppContext, method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
  const res = await ctx.fetch(`${ctx.config.TOOLSHED_URL!.replace(/\/$/, '')}${path}`, {
    method,
    headers: { authorization: `Bearer ${ctx.config.TOOLSHED_TOKEN}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.ok) return res.json();
  if (res.status === 404) throw new HttpError(502, 'It is an older Toolshed than this hub needs: update it.');
  const said = ((await res.json().catch(() => ({}))) as { readonly error?: unknown }).error;
  throw new HttpError(res.status === 403 || res.status === 409 || res.status === 422 ? 409 : 502, res.status === 403 ? 'This hub may read the Toolshed and change nothing there: its token is a viewer’s.' : typeof said === 'string' ? said : `Toolshed answered ${res.status}`);
}

const nameOf = (tool: string): string => tool.slice(tool.indexOf('/') + 1).toLowerCase();

/** Everybody's packs, opened into tools. */
export function opened(held: z.output<typeof HoldingsSchema>, shed: z.output<typeof ShedSchema>): Holdings {
  const tools = new Map<string, { id: string; parts: Set<string>; shelf: boolean; versions: { kind: string; version: string }[] }>();
  const tool = (id: string) => {
    const t = tools.get(id) ?? { id, parts: new Set<string>(), shelf: false, versions: [] };
    tools.set(id, t);
    return t;
  };
  for (const t of shed.tools ?? []) {
    const at = tool(t.name.toLowerCase());
    at.parts.add(`${t.kind}/${t.name}`);
    if (t.version) at.versions.push({ kind: t.kind, version: t.version });
  }
  const packs = new Map((shed.packs ?? []).map((p) => [p.name, p]));
  for (const p of packs.values()) for (const s of p.shelf ?? []) tool(s.tool.toLowerCase()).shelf = true;
  const people = new Map<string, PersonHolds>();
  for (const h of held.people) {
    const has = new Map<string, { sprout: boolean; computer: boolean }>();
    const named = new Set<string>();
    const gone = { tools: new Set(h.taken?.tools ?? []), shelf: new Set(h.taken?.shelf ?? []) };
    const add = (id: string, where: 'sprout' | 'computer', own: boolean): void => {
      const at = has.get(id) ?? { sprout: false, computer: false };
      at[where] = true;
      has.set(id, at);
      if (own) named.add(id);
    };
    for (const [where, list] of [['computer', h.laptop], ['sprout', h.session]] as const)
      for (const { pack, ring } of list) {
        const p = packs.get(pack);
        const r = p?.rings?.find((x) => x.name === ring);
        const own = !!(r?.people?.length || r?.groups?.length) || !r;
        // A take holds for sessions; a computer keeps its copy until its pack goes.
        for (const t of p?.tools ?? []) if (where === 'computer' || !gone.tools.has(t)) add(nameOf(t), where, own);
        if (where === 'sprout') for (const s of p?.shelf ?? []) if (!gone.shelf.has(s.tool)) add(s.tool.toLowerCase(), where, own);
      }
    people.set(h.person.toLowerCase(), { tools: has, named, ...(h.error ? { error: h.error } : {}) });
  }
  return { tools: new Map([...tools].map(([id, t]) => [id, { ...t, parts: [...t.parts] }])), people, changes: held.changes, digest: held.shedDigest };
}

/** What is held once the changes made here are in it. A computer keeps its copy of what was taken. */
function laid(h: Holdings, made: readonly Made[]): Holdings {
  if (!made.length) return h;
  const people = new Map(h.people);
  for (const m of made)
    for (const who of m.people) {
      const p = people.get(who) ?? { tools: new Map(), named: new Set() };
      const tools = new Map(p.tools);
      const at = tools.get(m.tool) ?? { sprout: false, computer: false };
      if (m.give) tools.set(m.tool, { ...at, sprout: true });
      else if (at.computer) tools.set(m.tool, { ...at, sprout: false });
      else tools.delete(m.tool);
      people.set(who, { ...p, tools });
    }
  return { ...h, people };
}

async function read(ctx: AppContext, k: Kept, who: readonly string[]): Promise<void> {
  const started = Date.now();
  try {
    const chunks = Array.from({ length: Math.ceil(who.length / AT_ONCE) }, (_, i) => who.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
    const [shed, ...held] = await Promise.all([ask(ctx, 'GET', '/v1/shed').then((b) => ShedSchema.parse(b)), ...chunks.map((people) => ask(ctx, 'POST', '/v1/holdings', { people }).then((b) => HoldingsSchema.parse(b)))]);
    const holds = opened({ shedDigest: held[0]?.shedDigest ?? '', changes: held.some((h) => h.changes), people: held.flatMap((h) => h.people) }, shed);
    k.made = k.made.filter((m) => m.digest === holds.digest && Date.now() - m.at < DELIVERED_MS);
    k.good = { at: Date.now(), holds };
    delete k.error;
    ctx.log.info('toolshed.holdings.read', { people: who.length, ms: Date.now() - started });
  } catch (err) {
    const message = err instanceof z.ZodError ? 'Toolshed answered in a shape this hub does not read' : err instanceof Error ? err.message : String(err);
    k.error = { at: Date.now(), message };
    ctx.log.warn('toolshed.holdings.failed', { error: message, ms: Date.now() - started });
  } finally {
    k.reading = undefined;
  }
}

/** What each of `addresses` holds: at once where it was read lately, and never longer than a page waits. */
export async function holdingsOf(ctx: AppContext, addresses: readonly string[], now = Date.now()): Promise<HoldingsRead> {
  if (!ctx.config.TOOLSHED_URL || !ctx.config.TOOLSHED_TOKEN) return { state: 'off' };
  const who = [...new Set(addresses.map((a) => a.toLowerCase()).filter((a) => a.includes('@')))].sort();
  const key = who.join('\n');
  let k = kept.get(ctx);
  if (!k) kept.set(ctx, (k = { who: key, made: [] }));
  const stale = !k.good || k.who !== key || now - k.good.at > FRESH_MS;
  if (stale && !k.reading && !(k.error && k.who === key && now - k.error.at < RETRY_MS)) {
    k.who = key;
    k.reading = read(ctx, k, who);
  }
  if (!k.good && k.reading) await Promise.race([k.reading, new Promise((r) => setTimeout(r, PATIENCE_MS).unref?.())]);
  if (k.good) return { state: 'read', at: k.good.at, holds: laid(k.good.holds, k.made), ...(k.error ? { error: k.error.message } : {}) };
  return k.error ? { state: 'failed', error: k.error.message } : { state: 'failed', error: 'It is still being read. Look again in a minute.', coming: true };
}

/** What everybody holds, and the address the Toolshed knows each person by. */
export interface EverybodyHolds {
  readonly shed: HoldingsRead;
  /** By the person's id: of the addresses they go by, the one packs name the most tools for, else their account's own. */
  readonly as: ReadonlyMap<string, string>;
}
export async function everybodyHolds(ctx: AppContext, folk: People): Promise<EverybodyHolds> {
  const mail = mailOf(folk);
  const shed = await holdingsOf(ctx, [...mail.values()].flat());
  const named = (at: string): number => (shed.state === 'read' ? (shed.holds.people.get(at)?.named.size ?? 0) : 0);
  return { shed, as: new Map([...mail].flatMap(([id, all]) => (all.length ? [[id, all.reduce((best, a) => (named(a) > named(best) ? a : best))] as const] : []))) };
}

/** A tool given to, or taken from, a person or a group of the estate's directory. */
export interface ToolChange {
  readonly person?: string;
  readonly group?: string;
  readonly name: string;
  readonly tool?: string;
  readonly shelf?: string;
  readonly give: boolean;
}

/** One tool given to or taken from the people named, as the change says it: each of them, or a group they are all in. */
export interface Asked {
  readonly tool: string;
  readonly give: boolean;
  readonly people: readonly string[];
  readonly changes: readonly ToolChange[];
}

/** Makes the changes in the Toolshed, all or none, and shows them from now on. `laptop` names what stays on a computer after a take. */
export async function changeTools(ctx: AppContext, asked: readonly Asked[], why: string): Promise<{ readonly url?: string; readonly laptop: readonly string[] }> {
  if (!ctx.config.TOOLSHED_URL || !ctx.config.TOOLSHED_TOKEN) throw new HttpError(409, 'This hub reads no Toolshed.');
  const done = ChangedSchema.parse(await ask(ctx, 'POST', '/v1/changes', { changes: asked.flatMap((a) => a.changes), why }));
  const k = kept.get(ctx);
  if (k?.good) {
    const { digest } = k.good.holds;
    k.made = [...k.made, ...asked.map((a) => ({ at: Date.now(), digest, tool: a.tool, give: a.give, people: a.people.map((x) => x.toLowerCase()) }))];
  }
  return { ...(done.url ? { url: done.url } : {}), laptop: done.laptop ?? [] };
}
