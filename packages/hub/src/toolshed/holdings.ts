/**
 * What every person holds, as the estate's Toolshed answers it now
 * (ORC-0080 point 3): the admins' one page reads it for everybody at once
 * (VAN-5048), and gives and takes a tool through it. Vantage keeps no copy
 * in its database. A read is held in this process for some minutes, served
 * while the next one runs. A change holds in the Toolshed at once, so what
 * it touched is read again before it is answered, and every process of the
 * hub reads again too: they count the changes together (`toolshed_reads`).
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { mailOf, type People } from '../shared/facts.ts';

const FRESH_MS = 10 * 60_000;
/** While something waits for a second yes, so a yes shows soon after it is given. */
const WAITING_MS = 60_000;
const RETRY_MS = 60_000;
/** Reading everybody asks the estate's directory about each of them. */
const TIMEOUT_MS = 30_000;
/** How long a page waits for the first read before it says it is still coming. */
const PATIENCE_MS = 1500;
/** The most people the Toolshed answers for in one call. */
const AT_ONCE = 2000;
/** The most moves one read takes. */
export const MOVES = 200;

const Packs = z.array(z.object({ pack: z.string(), ring: z.string() })).default([]);
const ChangeSchema = z.object({ person: z.string().optional(), group: z.string().optional(), name: z.string().optional(), tool: z.string().optional(), shelf: z.string().optional(), give: z.boolean() });
const AskSchema = z.object({ id: z.string(), askedAt: z.string(), by: z.string(), changes: z.array(ChangeSchema), reasons: z.array(z.string()).nullish(), state: z.string(), url: z.string().optional(), note: z.string().optional() });
const HoldingsSchema = z.object({
  changes: z.boolean().default(false),
  people: z.array(
    z.object({
      person: z.string(),
      laptop: Packs,
      session: Packs,
      taken: z.object({ tools: z.array(z.string()).nullish(), shelf: z.array(z.string()).nullish() }).nullish(),
      /** A computer of theirs does not follow a change yet. A Toolshed that does not say keeps none. */
      unkept: z.boolean().default(true),
      error: z.string().optional(),
    }),
  ),
  waiting: z.array(AskSchema).default([]),
});
type HeldRead = z.output<typeof HoldingsSchema>;
const ShedSchema = z.object({
  tools: z.array(z.object({ name: z.string(), kind: z.string(), version: z.string().optional() })).nullish(),
  packs: z
    .array(
      z.object({
        name: z.string(),
        /** What was given by hand, not by a reviewed pack. */
        given: z.boolean().default(false),
        tools: z.array(z.string()).nullish(),
        rings: z.array(z.object({ name: z.string(), people: z.array(z.string()).nullish(), groups: z.array(z.string()).nullish() })).nullish(),
        shelf: z.array(z.object({ tool: z.string(), level: z.string() })).nullish(),
      }),
    )
    .nullish(),
});
type ShedRead = z.output<typeof ShedSchema>;
const ChangedSchema = z.object({ changed: z.boolean().default(true), laptop: z.array(z.string()).nullish(), asked: AskSchema.nullish() });
const MovesSchema = z.object({ items: z.array(z.object({ serial: z.number(), person: z.string(), gained: z.array(z.string()).nullish(), lost: z.array(z.string()).nullish() })) });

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

const BY_ITSELF = new Set(['plugin', 'skill', 'agent', 'mcp_server', 'cli']);
/** Whether this part is given and taken by itself: an app or an image is installed with its whole pack. */
export const byItself = (part: string): boolean => BY_ITSELF.has(part.split('/')[0]!);

/** A change that waits for a second yes, as the Toolshed keeps it. */
export type Waiting = z.output<typeof AskSchema>;

/** Whether a tool is given and taken at all: some part of it is by itself, or it is one a session opens. */
export const givable = (t: ShedTool): boolean => t.shelf || t.parts.some(byItself);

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
  /** What waits for a second yes, oldest first. */
  readonly waiting: readonly Waiting[];
}

export type HoldingsRead =
  | { readonly state: 'off' }
  | { readonly state: 'read'; readonly at: number; readonly holds: Holdings; readonly error?: string }
  /** `coming`: the first read is still running. */
  | { readonly state: 'failed'; readonly error: string; readonly coming?: true };

interface Kept {
  who: string;
  /** What was read, and how many changes the hub had made by then. */
  good?: { readonly at: number; readonly turn: number; readonly shed: ShedRead; readonly held: HeldRead; readonly holds: Holdings };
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

/** The name people know a tool by, from what the Toolshed calls it. */
export const nameOf = (tool: string): string => tool.slice(tool.indexOf('/') + 1).toLowerCase();

/** Everybody's packs, opened into tools. */
export function opened(held: HeldRead, shed: ShedRead): Holdings {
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
        // A computer that does not follow a change yet has what the reviewed packs put there, and no more.
        const stays = where === 'computer' && h.unkept;
        if (stays && p?.given) continue;
        for (const t of p?.tools ?? []) if (stays || !gone.tools.has(t)) add(nameOf(t), where, own);
        if (where === 'sprout') for (const s of p?.shelf ?? []) if (!gone.shelf.has(s.tool)) add(s.tool.toLowerCase(), where, own);
      }
    people.set(h.person.toLowerCase(), { tools: has, named, ...(h.error ? { error: h.error } : {}) });
  }
  return { tools: new Map([...tools].map(([id, t]) => [id, { ...t, parts: [...t.parts] }])), people, changes: held.changes, waiting: held.waiting };
}

const shedNow = async (ctx: AppContext): Promise<ShedRead> => ShedSchema.parse(await ask(ctx, 'GET', '/v1/shed'));

async function heldNow(ctx: AppContext, who: readonly string[]): Promise<HeldRead> {
  const chunks = Array.from({ length: Math.ceil(who.length / AT_ONCE) }, (_, i) => who.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
  const held = await Promise.all(chunks.map((people) => ask(ctx, 'POST', '/v1/holdings', { people }).then((b) => HoldingsSchema.parse(b))));
  return { changes: held.some((h) => h.changes), people: held.flatMap((h) => h.people), waiting: held[0]?.waiting ?? [] };
}

const wordsOf = (err: unknown): string => (err instanceof z.ZodError ? 'Toolshed answered in a shape this hub does not read' : err instanceof Error ? err.message : String(err));

async function read(ctx: AppContext, k: Kept, who: readonly string[], turn: number): Promise<void> {
  const started = Date.now();
  try {
    const [shed, held] = await Promise.all([shedNow(ctx), heldNow(ctx, who)]);
    k.good = { at: Date.now(), turn, shed, held, holds: opened(held, shed) };
    delete k.error;
    ctx.log.info('toolshed.holdings.read', { people: who.length, ms: Date.now() - started });
  } catch (err) {
    const message = wordsOf(err);
    k.error = { at: Date.now(), message };
    ctx.log.warn('toolshed.holdings.failed', { error: message, ms: Date.now() - started });
  } finally {
    k.reading = undefined;
  }
}

/** Reads again what a change touched, and lays it over what is kept. One that fails leaves the next page to read it all. */
async function readAgain(ctx: AppContext, k: Kept, who: readonly string[], turn: number): Promise<void> {
  await k.reading;
  const was = k.good;
  if (!was || !who.length) return;
  try {
    const [shed, now] = await Promise.all([shedNow(ctx), heldNow(ctx, who)]);
    const fresh = new Map(now.people.map((x) => [x.person.toLowerCase(), x]));
    const held = { ...now, people: was.held.people.map((x) => fresh.get(x.person.toLowerCase()) ?? x) };
    // A change this process did not make came in between: its people are read with everybody's.
    k.good = { at: was.at, turn: was.turn === turn - 1 ? turn : was.turn, shed, held, holds: opened(held, shed) };
  } catch (err) {
    ctx.log.warn('toolshed.holdings.failed', { error: wordsOf(err), after: 'a change' });
  }
}

/** How many times what people hold changed under this hub, by its own changes and by moves it heard of. */
const turnOf = async (ctx: AppContext, orgId: string): Promise<number> => (await maybe<{ turn: number }>(ctx.db, 'select turn from toolshed_reads where org_id = $1', [orgId]))?.turn ?? 0;
export const turned = async (db: Db, orgId: string): Promise<number> => (await db.query<{ turn: number }>('insert into toolshed_reads (org_id, turn) values ($1, 1) on conflict (org_id) do update set turn = toolshed_reads.turn + 1 returning turn', [orgId]))[0]!.turn;

/** What each of `addresses` holds: at once where it was read lately, and never longer than a page waits. */
export async function holdingsOf(ctx: AppContext, orgId: string, addresses: readonly string[], now = Date.now()): Promise<HoldingsRead> {
  if (!ctx.config.TOOLSHED_URL || !ctx.config.TOOLSHED_TOKEN) return { state: 'off' };
  const who = [...new Set(addresses.map((a) => a.toLowerCase()).filter((a) => a.includes('@')))].sort();
  const key = who.join('\n');
  const turn = await turnOf(ctx, orgId);
  let k = kept.get(ctx);
  if (!k) kept.set(ctx, (k = { who: key }));
  const moved = !!k.good && k.good.turn !== turn;
  const stale = !k.good || moved || k.who !== key || now - k.good.at > (k.good.holds.waiting.length ? WAITING_MS : FRESH_MS);
  if (stale && !k.reading && !(k.error && k.who === key && now - k.error.at < RETRY_MS)) {
    k.who = key;
    k.reading = read(ctx, k, who, turn);
  }
  if ((!k.good || moved) && k.reading) await Promise.race([k.reading, new Promise((r) => setTimeout(r, PATIENCE_MS).unref?.())]);
  if (k.good) return { state: 'read', at: k.good.at, holds: k.good.holds, ...(k.error ? { error: k.error.message } : {}) };
  return k.error ? { state: 'failed', error: k.error.message } : { state: 'failed', error: 'It is still being read. Look again in a minute.', coming: true };
}

/** What everybody holds, and the address the Toolshed knows each person by. */
export interface EverybodyHolds {
  readonly shed: HoldingsRead;
  /** By the person's id: of the addresses they go by, the one packs name the most tools for, else their account's own. */
  readonly as: ReadonlyMap<string, string>;
}
export async function everybodyHolds(ctx: AppContext, orgId: string, folk: People): Promise<EverybodyHolds> {
  const mail = mailOf(folk);
  const shed = await holdingsOf(ctx, orgId, [...mail.values()].flat());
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

/** What one press did: `changed` is false when nothing moved, `laptop` is what a computer of theirs does not follow yet, `asked` what waits for a second yes. */
export interface Changed {
  readonly changed: boolean;
  readonly laptop: readonly string[];
  readonly asked?: Waiting;
}

/** Makes the changes in the Toolshed, all or none, in the name of `by`, and reads `people` again. */
export async function changeTools(ctx: AppContext, orgId: string, o: { readonly changes: readonly ToolChange[]; readonly people: readonly string[]; readonly by: string; readonly why: string }): Promise<Changed> {
  if (!ctx.config.TOOLSHED_URL || !ctx.config.TOOLSHED_TOKEN) throw new HttpError(409, 'This hub reads no Toolshed.');
  const done = ChangedSchema.parse(await ask(ctx, 'POST', '/v1/changes', { changes: o.changes, by: o.by, why: o.why }));
  const turn = await turned(ctx.db, orgId);
  const k = kept.get(ctx);
  if (k) await readAgain(ctx, k, [...new Set(o.people.map((x) => x.toLowerCase()))], turn);
  return { changed: done.changed, laptop: done.laptop ?? [], ...(done.asked ? { asked: done.asked } : {}) };
}

/** People whose groups changed after a move, oldest first, and what that gave them and took. */
export async function movesAfter(ctx: AppContext, after: number): Promise<z.output<typeof MovesSchema>['items']> {
  return MovesSchema.parse(await ask(ctx, 'GET', `/v1/moves?after=${after}&limit=${MOVES}`)).items;
}
