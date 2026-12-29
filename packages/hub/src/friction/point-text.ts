/**
 * A friction point as text (VAN-3196, VAN-5002): `friction/points` lists
 * every point, and `friction/points/<slug>` is one, as YAML an agent reads
 * and writes, with no tool of its own. Adding one is one write by the
 * agent in the conversation that named the friction; the hub answers with
 * today's number, and keeps the hub's as the point's start when the write
 * gives none. A person reads their own numbers; the hub's sum is there
 * only for whoever reads the Friction room (VAN-3094).
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ChangeResult } from '../text/change.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { can } from '../roles.ts';
import { audit } from '../audit.ts';
import { clockIn, timeZone } from '../day.ts';
import { scopeNamed } from '../scopes/repo.ts';
import { requireWorkspace } from '../authz.ts';
import { parseReads } from '../tracking/goal.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { METRICS, scoreOf, type Day } from './read.ts';
import { hubDaysOf } from './hub.ts';
import { isWatched, LOAD_KINDS, LOAD_NUMBERS, measures, overDays, pointAt, pointOn, pointRows, pointsOf, targetWords, trendOf, uncounted, valueWords, type Counted, type Point, type PointRow, type PointValue } from './points.ts';
import { keepDays, readNow, WATCH_DAYS, watchedOn } from './watched.ts';

export const POINTS_ADDRESS = 'friction/points';
export const pointAddress = (slug: string): string => `${POINTS_ADDRESS}/${slug}`;

/** A point's name in its address. */
export const POINT_SLUG = /^[a-z][a-z0-9-]{1,47}$/;

/** Whether the hub can judge a card: it holds a model credential. */
export const judges = (ctx: Pick<AppContext, 'ai' | 'config'>): boolean => !!ctx.ai || sproutConfigured(ctx.config);

const Words = z.string().trim().min(1);
const CountedSchema = z.union([
  z.object({ from: z.literal('score'), metric: z.enum(Object.keys(METRICS) as [keyof typeof METRICS, ...(keyof typeof METRICS)[]]) }).strict(),
  z.object({ from: z.literal('score'), measure: Words, part: z.string().optional(), of: Words.optional() }).strict(),
  z.object({ from: z.literal('history'), event: z.string().regex(/^[a-z][a-z-]*$/), where: z.record(z.string(), z.coerce.string()).optional(), whose: z.enum(['to', 'by']) }).strict(),
  z.object({ from: z.literal('judge'), of: z.enum(['steps', 'questions']), question: Words.max(600) }).strict(),
  z.object({ from: z.literal('load'), of: z.enum(LOAD_KINDS), name: Words.max(200), number: z.enum(LOAD_NUMBERS) }).strict(),
  z.object({ from: z.literal('fact'), space: Words.max(80), reads: Words.max(300) }).strict(),
  z.object({ from: z.literal('not yet'), why: Words.max(400) }).strict(),
]);

const PointSchema = z
  .object({
    point: z.string().optional(),
    costs: Words.max(300).describe('What it costs a person, in one sentence'),
    counted: CountedSchema,
    better: z.enum(['lower', 'higher']),
    target: z.number().nullable().optional(),
    'named by': Words.max(40).describe('The record or item that named it'),
    'fixed by': z.string().max(40).nullable().optional(),
    scope: z.string().max(120).nullable().optional(),
    until: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('never')]).optional(),
    start: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), n: z.number(), of: z.number().positive().optional(), note: z.string().max(200).optional() }).strict().optional(),
    // The numbers a read hands over; a write ignores them.
    yours: z.unknown().optional(),
    hub: z.unknown().optional(),
    counts: z.unknown().optional(),
  })
  .strict();

/** A person's numbers for a point, or the hub's: today, the last seven days, and how it moved. */
interface Numbers {
  readonly today: PointValue | null;
  readonly week: PointValue | null;
  readonly trend: string;
}

export function numbersOf(p: Point, days: readonly Day[]): Numbers {
  return { today: days.length ? pointOn(p, days.at(-1)!) : null, week: overDays(days.slice(-7).map((d) => pointOn(p, d))), trend: trendOf(p, days) };
}

const numbersYaml = (n: Numbers): Record<string, string> => ({ today: valueWords(n.today), 'last 7 days': valueWords(n.week), trend: n.trend });

/** The point as its text: what it is, then the numbers the reader may see. */
export function pointYaml(p: Point, yours: Numbers, hub: Numbers | null, why: string | undefined): string {
  const doc: Record<string, unknown> = {
    point: p.slug,
    costs: p.costs,
    counted: p.counted,
    better: p.better,
    target: p.target,
    'named by': p.namedBy,
    ...(p.fixedBy ? { 'fixed by': p.fixedBy } : {}),
    ...(p.scope ? { scope: p.scope } : {}),
    ...(isWatched(p.counted) ? { until: p.until ?? 'never' } : {}),
    start: { day: p.start.day, ...(p.start.value ? { n: p.start.value.n, ...(p.start.value.of !== undefined ? { of: p.start.value.of } : {}) } : {}), ...(p.start.note ? { note: p.start.note } : {}) },
    ...(why ? { counts: why } : {}),
    ...(isWatched(p.counted) ? {} : { yours: numbersYaml(yours) }),
    ...(hub ? { hub: numbersYaml(hub) } : {}),
  };
  return `# A friction point (guide#your-friction-score). ${p.builtin ? 'Vantage ships it: a write sets its target, scope, and fixed by.' : 'A write changes it.'} The numbers under yours${hub ? ' and hub' : ''} are the hub's; a write ignores them.\n${stringify(doc, { lineWidth: 0 })}`;
}

/** Every point as a page's rows over the days given: a person's own, or the hub's sum held to each start. */
export async function pagePoints(ctx: AppContext, orgId: string, days: readonly Day[], against: boolean): Promise<PointRow[]> {
  // A person's own page leaves out the watched numbers: they are of a thing, never of a person.
  return pointRows((await pointsOf(ctx.db, orgId)).filter((p) => (against ? watchedOn(p, clockIn(timeZone(), new Date()).day) : !isWatched(p.counted))), days, judges(ctx), against);
}

/** The last fifteen days of the reader's own score, and of the hub's for a reader of the Friction room. */
async function daysFor(ctx: AppContext, p: Principal): Promise<{ readonly yours: readonly Day[]; readonly hub: readonly Day[] | null }> {
  const yours = (await scoreOf(ctx.dbRead, p.orgId, p.userId, new Date(), 15)).days;
  return { yours, hub: can(p, 'friction', 'read') ? await hubDays(ctx, p.orgId, 15) : null };
}

/** The hub's days summed, in the hub's time zone, the newest last. */
export async function hubDays(ctx: Pick<AppContext, 'dbRead'>, orgId: string, n: number, now = new Date()): Promise<Day[]> {
  const zone = timeZone();
  return (await hubDaysOf(ctx.dbRead, orgId, null, clockIn(zone, new Date(now.getTime() - (n - 1) * 86_400_000)).day, clockIn(zone, now).day)).days;
}

export async function pointThing(ctx: AppContext, p: Principal, slug: string): Promise<{ address: string; version: string; text: string }> {
  const point = await pointAt(ctx.db, p.orgId, slug);
  if (!point) throw new HttpError(404, `no friction point ${slug}; ${POINTS_ADDRESS} lists them, and a write to ${pointAddress(slug)} adds it (guide#your-friction-score)`);
  const d = await daysFor(ctx, p);
  const text = pointYaml(point, numbersOf(point, d.yours), d.hub ? numbersOf(point, d.hub) : null, uncounted(point, judges(ctx)));
  return { address: pointAddress(slug), version: (await sha256(text)).slice(0, 16), text };
}

/** Every point with the reader's numbers, as one line each. */
export async function pointsLines(ctx: AppContext, p: Principal): Promise<string[]> {
  const points = await pointsOf(ctx.db, p.orgId);
  const d = await daysFor(ctx, p);
  return points.map((x) => {
    const y = numbersOf(x, d.yours);
    const h = d.hub ? numbersOf(x, d.hub) : null;
    const why = uncounted(x, judges(ctx));
    return `- ${pointAddress(x.slug)}: ${x.costs}. Yours today ${valueWords(y.today)}, ${y.trend}${h ? `; the hub's today ${valueWords(h.today)}, ${h.trend}` : ''}. Target ${targetWords(x)}; when named (${x.start.day}) ${valueWords(x.start.value)}. ${x.better === 'lower' ? 'Lower' : 'Higher'} is better. Named by ${x.namedBy}${x.fixedBy ? `, fixed by ${x.fixedBy}` : ''}.${why ? ` ${why}.` : ''}`;
  });
}

export async function pointsText(ctx: AppContext, p: Principal): Promise<string> {
  return `# Friction points\n\nEach named kind of friction, with your own number${can(p, 'friction', 'read') ? ' and the hub\'s' : ''}. Read one at ${pointAddress('<slug>')}; a write there adds one (guide#your-friction-score).\n\n${(await pointsLines(ctx, p)).join('\n')}\n`;
}

/** Checks what a point is counted from names something the hub keeps. */
async function checkCounted(ctx: AppContext, p: Principal, c: Counted): Promise<void> {
  if (c.from === 'load' && !(await ctx.db.query('select 1 from load_days where kind = $1 and name = $2 limit 1', [c.of, c.name])).length) {
    const near = await ctx.db.query<{ name: string }>('select name from load_days where kind = $1 and name ilike $2 group by name order by sum(calls) desc limit 5', [c.of, `%${c.name.replace(/[%_\\]/g, '')}%`]);
    throw badRequest(`the hub has counted no ${c.of} ${c.name}${near.length ? `; it has ${near.map((r) => r.name).join(', ')}` : ''}. A route reads as GET /w/:slug`);
  }
  if (c.from === 'fact') {
    parseReads(c.reads);
    await requireWorkspace(ctx.db, p, c.space, 'viewer');
    if (!(await readNow(ctx.db, p.orgId, c)).length) throw badRequest(`${c.reads} in ${c.space} reads no number now; name a number a connector there has read, as catalog:svc-orders#open_incidents`);
  }
  if (c.from === 'score' && 'measure' in c && !measures().includes(c.measure)) throw badRequest(`the score keeps no measure ${c.measure}; it keeps ${measures().join(', ')}, or count from one of its ten numbers with metric: ${Object.keys(METRICS).join(', ')}`);
}

/** The last day a watched number is watched: the one named, else WATCH_DAYS from today, or for good on `never`. A point of any other count is kept for good. */
function untilOf(said: string | undefined, c: Counted, was?: string): string | null {
  if (!isWatched(c) || said === 'never') return null;
  return said ?? was ?? clockIn(timeZone(), new Date(Date.now() + WATCH_DAYS * 86_400_000)).day;
}

/** Adds a point, or changes one. Anyone may add one; its writer, or whoever acts in the Friction room, changes it. A point Vantage ships changes only its target, scope, and fixed by. */
export async function writePoint(ctx: AppContext, p: Principal, slug: string, text: string): Promise<ChangeResult> {
  const address = pointAddress(slug);
  if (!POINT_SLUG.test(slug)) throw badRequest(`a point's name is lowercase words joined by dashes, as ${pointAddress('machine-steps')}`);
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (err) {
    throw badRequest(`the point is not YAML: ${(err as Error).message}`);
  }
  const r = PointSchema.safeParse(raw);
  if (!r.success) throw badRequest(`the point does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'point'}: ${i.message}`).join('; ')}. It names costs, counted, better, and named by (guide#your-friction-score)`);
  const x = r.data;
  if (x.point !== undefined && x.point !== slug) throw badRequest(`the text names point ${x.point}, but is written to ${address}`);
  await checkCounted(ctx, p, x.counted);
  if (x.scope && !(await scopeNamed(ctx.db, p.orgId, x.scope))) throw badRequest(`no scope ${x.scope}: name one from scopes, or leave scope out for the whole hub`);
  const was = await pointAt(ctx.db, p.orgId, slug);
  const acts = can(p, 'friction', 'act');
  if (was) {
    const [own] = await ctx.db.query<{ created_by: string | null }>('select created_by from friction_points where org_id = $1 and slug = $2', [p.orgId, slug]);
    if (!acts && own?.created_by !== p.userId) throw forbidden(`${address} is changed by whoever added it, or whoever acts in the Friction room`);
    if (was.builtin && (JSON.stringify(x.counted) !== JSON.stringify(was.counted) || x.costs !== was.costs || x.better !== was.better)) throw badRequest(`${address} ships with Vantage: its words and how it is counted stay as they are; a write sets its target, scope, and fixed by`);
    await ctx.db.query(
      `update friction_points set costs = $3, counted = $4, better = $5, target = $6, named_by = $7, fixed_by = $8, scope = $9, watch_until = $10, updated_at = now() where org_id = $1 and slug = $2`,
      [p.orgId, slug, x.costs, JSON.stringify(x.counted), x.better, x.target ?? null, was.builtin ? was.namedBy : x['named by'], x['fixed by'] ?? null, x.scope ?? null, untilOf(x.until, x.counted, was.until ?? undefined)],
    );
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'friction.point.changed', surface: p.surface, target: slug });
    return { address, status: 'saved', message: `saved ${address}` };
  }
  const today = clockIn(timeZone(), new Date()).day;
  const point: Point = { slug, builtin: false, costs: x.costs, counted: x.counted, better: x.better, target: x.target ?? null, namedBy: x['named by'], fixedBy: x['fixed by'] ?? null, scope: x.scope ?? null, until: untilOf(x.until, x.counted), start: { day: today, value: null, note: null } };
  // The start is the number the write gives, as measured; else the hub's today, which the worker fills on the first day that counts it.
  const read = isWatched(point.counted) ? await readNow(ctx.db, p.orgId, point.counted) : [];
  const hub = isWatched(point.counted) ? { today: read.findLast((d) => d.day === today)?.value ?? null } : numbersOf(point, await hubDays(ctx, p.orgId, 15));
  const start = x.start ? { n: x.start.n, of: x.start.of ?? null, day: x.start.day ?? today, note: x.start.note ?? null } : { n: hub.today?.n ?? null, of: hub.today?.of ?? null, day: today, note: null };
  await ctx.db.query(
    `insert into friction_points (org_id, slug, costs, counted, better, target, named_by, fixed_by, scope, start_day, start_n, start_of, start_note, created_by, watch_until) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [p.orgId, slug, x.costs, JSON.stringify(x.counted), x.better, x.target ?? null, x['named by'], x['fixed by'] ?? null, x.scope ?? null, start.day, start.n, start.of, start.note, p.userId, point.until],
  );
  await keepDays(ctx.db, p.orgId, slug, read);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'friction.point.added', surface: p.surface, target: slug });
  const why = uncounted(point, judges(ctx));
  const yours = numbersOf(point, (await scoreOf(ctx.dbRead, p.orgId, p.userId, new Date(), 15)).days);
  const startWords = start.n === null ? 'it has no start yet: the hub keeps its first day that counts one' : `its start is ${valueWords({ n: start.n, ...(start.of === null ? {} : { of: start.of }) })} on ${start.day}`;
  return { address, status: 'created', message: `created ${address}. ${why ? `${why}.` : `Today yours is ${valueWords(yours.today)}${acts || can(p, 'friction', 'read') ? `, the hub's ${valueWords(hub.today)}` : ''}.`} ${startWords}. Now fix the friction it counts.` };
}
