/**
 * Friction points (VAN-3196): each named kind of friction, with a row of
 * its own in the score. A point says what it costs a person, how it is
 * counted, which way is better, its target, its number on the day it was
 * named, the record or item that named it, and the item that fixes it.
 * The ten numbers the score began with are points in the same list, and
 * so is every point an agent adds: one list (VAN-0029). A point is
 * counted one of three ways: from a number the score already keeps, from
 * item history, which the worker counts by day, or by the hub's own
 * judge, which reads each card once (point-reads.ts). One it cannot count
 * yet says so, and its days show as missing, never as zero.
 */
import type { Db } from '../db/db.ts';
import { metricOf, METRICS, TURN_SHARE, type Day, type Metric } from './read.ts';
import { MEASURE } from './days.ts';

/** What the load ledger keeps a line for each of, and the numbers a line has: calls, the share that failed, and the time 99 of 100 stay under, in milliseconds. */
export const LOAD_KINDS = ['route', 'tool', 'job', 'loop'] as const;
export type LoadKind = (typeof LOAD_KINDS)[number];
export const LOAD_NUMBERS = ['calls', 'errors', 'p99'] as const;
export type LoadNumber = (typeof LOAD_NUMBERS)[number];

/** How a point is counted. */
export type Counted =
  /** From a number the score keeps: one of its ten, or a measure it keeps by day, one part of it or all. */
  | { readonly from: 'score'; readonly metric: Metric }
  | { readonly from: 'score'; readonly measure: string; readonly part?: string | undefined; /** The measure it is a share of. */ readonly of?: string | undefined }
  /** From item history: the events of one type whose data holds each field named, asked of the person (`to`) or made by them (`by`). */
  | { readonly from: 'history'; readonly event: string; readonly where?: Readonly<Record<string, string>> | undefined; readonly whose: 'to' | 'by' }
  /** By the hub's judge: of each step, or each other question an agent asked, the share for which its answer to the question is yes. */
  | { readonly from: 'judge'; readonly of: 'steps' | 'questions'; readonly question: string }
  /** From the hub's own load ledger, by day: one route, tool, job, or loop, and which of its numbers (watched.ts). */
  | { readonly from: 'load'; readonly of: LoadKind; readonly name: string; readonly number: LoadNumber }
  /** From a fact a connector in the space reads, as a goal's measure names one: `<connector>:<entity>#<fact>`. */
  | { readonly from: 'fact'; readonly space: string; readonly reads: string }
  /** Not counted yet, and why. */
  | { readonly from: 'not yet'; readonly why: string };

/** A number the hub reads by itself each day, of a thing and never of a person: what the watch list holds. */
export type Watched = Extract<Counted, { from: 'load' | 'fact' }>;
export const isWatched = (c: Counted): c is Watched => c.from === 'load' || c.from === 'fact';

export type Better = 'lower' | 'higher';

/** A point's number on a day: a count, or `n` of `of` judged. Null where nothing counted it. */
export interface PointValue {
  readonly n: number;
  readonly of?: number;
}

export interface Point {
  readonly slug: string;
  /** Shipped with Vantage: its words and how it is counted stay in code. */
  readonly builtin: boolean;
  /** What it costs a person, in one sentence. */
  readonly costs: string;
  readonly counted: Counted;
  readonly better: Better;
  /** None unless someone chose the gate. */
  readonly target: number | null;
  /** The record or item that named it. */
  readonly namedBy: string;
  readonly fixedBy: string | null;
  /** The scope whose steward answers for it; null for the whole hub. */
  readonly scope: string | null;
  /** The last day it is watched; null for good. */
  readonly until: string | null;
  /** Its number on the day it was named; null until a day counts it. */
  readonly start: { readonly day: string; readonly value: PointValue | null; readonly note: string | null };
}

/** The measure a point's own count is kept under, by its slug, and the measure of what the judge read. */
const POINT = MEASURE.point;
const POINT_OF = MEASURE.pointOf;

/** The day the score's ten numbers were named. */
const SCORE_NAMED = '2026-12-16';

const kebab = (m: string): string => m.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The judge's question for steps a machine could have done (ORC-2007). */
export const MACHINE_QUESTION =
  'Could a computer carry out the act this step asks for, so that the person only needed to give a yes, or to type a fact only they know into a question? Answer no only when the act needs the person\'s own body, their own sign-in, passkey, or secret, or another human, or when it is not an act at all.';

/** The points Vantage ships, in every hub. */
export const BUILTIN: readonly Omit<Point, 'builtin' | 'until'>[] = [
  ...(Object.keys(METRICS) as Metric[]).map((m) => ({
    slug: kebab(m),
    costs: METRICS[m].words,
    counted: { from: 'score' as const, metric: m },
    better: METRICS[m].better,
    // The one of the ten whose target someone chose: cards that are not the person's to do (VAN-3205).
    target: m === 'upkeep' ? 0 : null,
    namedBy: 'VAN-3196',
    fixedBy: null,
    scope: null,
    start: { day: SCORE_NAMED, value: null, note: null },
  })),
  {
    slug: 'machine-steps',
    costs: 'Steps handed to a person that a machine could have done, where their part was only a yes or a fact',
    counted: { from: 'judge', of: 'steps', question: MACHINE_QUESTION },
    better: 'lower',
    // ORC-2007: the bar is no step outside a presence.
    target: 0,
    namedBy: 'ORC-2007',
    fixedBy: 'ORCW-371',
    scope: null,
    start: { day: '2026-12-24', value: { n: 29, of: 38 }, note: 'open steps on one estate\'s hub, sorted by title by hand' },
  },
  {
    slug: 'unheld-dependencies',
    costs: 'Work one item waited on that an agent said only in a conversation, so the hub did not hold it',
    counted: { from: 'score', measure: MEASURE.lateWait },
    better: 'lower',
    target: null,
    namedBy: 'VAN-3218',
    fixedBy: null,
    scope: null,
    start: { day: '2026-12-24', value: null, note: 'a floor: a dependency nobody wrote down leaves no trace, and a wait counts as late only where the hub keeps the conversation\'s turns' },
  },
  {
    slug: 'sprout-corrections',
    costs: "Answers of Sprout's that a person turned back, by a thumbs down or in what they wrote next",
    counted: { from: 'score', measure: MEASURE.corrected, of: MEASURE.answered },
    better: 'lower',
    target: null,
    namedBy: 'ORC-4024',
    fixedBy: null,
    scope: null,
    start: { day: '2026-12-30', value: null, note: 'a floor: a person who leaves without a word turned nothing back that the hub can see' },
  },
];

/** A point's number on one day. */
export function pointOn(p: Pick<Point, 'slug' | 'counted'>, d: Day): PointValue | null {
  const c = p.counted;
  switch (c.from) {
    case 'score': {
      if ('metric' in c) {
        const v = metricOf(c.metric, d);
        return v === null ? null : { n: v };
      }
      // A measure the score keeps for this day: all its parts, or one.
      const sum = (measure: string, part?: string): number => Object.entries(d.raw).reduce((s, [k, x]) => (k === `${measure}|${part ?? ''}` || (part === undefined && k.startsWith(`${measure}|`)) ? s + x : s), 0);
      if (c.of === undefined) return { n: sum(c.measure, c.part) };
      const of = sum(c.of);
      return of ? { n: sum(c.measure, c.part), of } : null;
    }
    case 'history':
      return { n: d.raw[`${POINT}|${p.slug}`] ?? 0 };
    case 'judge': {
      const of = d.raw[`${POINT_OF}|${p.slug}`] ?? 0;
      return of ? { n: d.raw[`${POINT}|${p.slug}`] ?? 0, of } : null;
    }
    case 'load':
    case 'fact': {
      const n = d.raw[`${POINT}|${p.slug}`];
      const of = d.raw[`${POINT_OF}|${p.slug}`];
      return n === undefined ? null : { n, ...(of === undefined ? {} : { of }) };
    }
    case 'not yet':
      return null;
  }
}

/** A value as one number to compare: a share of what was judged, or a count. */
export const numberOf = (v: PointValue): number => (v.of !== undefined ? (v.of ? v.n / v.of : 0) : v.n);

/** A point over days: what the judge read, summed; any other number, its mean a day. Null where no day counted it. */
export function overDays(vs: readonly (PointValue | null)[]): PointValue | null {
  const got = vs.filter((v): v is PointValue => v !== null);
  if (!got.length) return null;
  const n = got.reduce((s, v) => s + v.n, 0);
  return got.some((v) => v.of !== undefined) ? { n, of: got.reduce((s, v) => s + (v.of ?? 0), 0) } : { n: n / got.length };
}

/** The smallest move that counts: five points of a share, else one whole thing. */
const floorOf = (v: PointValue): number => (v.of !== undefined || (v.n > 0 && v.n < 1) ? 0.05 : 1);

/** Whether `now` is worse than `then` for a point: by more than its smallest move and by more than a fifth. */
export function worse(better: Better, then: PointValue, now: PointValue): boolean {
  const a = numberOf(then);
  const b = numberOf(now);
  const by = better === 'lower' ? b - a : a - b;
  return by > floorOf(then) && by > Math.abs(a) * TURN_SHARE;
}

/** Whether a point is worse than it was named to be: past its target for a watched number with one, else worse than its start. */
export const isWorse = (p: Pick<Point, 'counted' | 'better' | 'target' | 'start'>, now: PointValue): boolean =>
  isWatched(p.counted) && p.target !== null ? past(p.better, p.target, now) : !!p.start.value && worse(p.better, p.start.value, now);

/** How a point moved: the last seven days against the seven before them. */
export type Trend = 'better' | 'worse' | 'same' | 'missing';

export function trendOf(p: Pick<Point, 'slug' | 'counted' | 'better'>, days: readonly Day[]): Trend {
  const week = overDays(days.slice(-7).map((d) => pointOn(p, d)));
  const before = overDays(days.slice(-14, -7).map((d) => pointOn(p, d)));
  if (!week || !before) return 'missing';
  if (worse(p.better, before, week)) return 'worse';
  if (worse(p.better === 'lower' ? 'higher' : 'lower', before, week)) return 'better';
  return 'same';
}

/** A value in words: `29 of 38`, a rate to one place, or a count. */
export function valueWords(v: PointValue | null): string {
  if (!v) return 'missing';
  if (v.of !== undefined) return `${v.n} of ${v.of}`;
  return Number.isInteger(v.n) ? String(v.n) : v.n.toFixed(v.n < 1 ? 2 : 1);
}

/** Whether a value is past a target someone chose: a watched number is held to it exactly. */
export const past = (better: Better, target: number, v: PointValue): boolean => (better === 'lower' ? numberOf(v) > target : numberOf(v) < target);

/** The target in words. */
export const targetWords = (p: Pick<Point, 'target' | 'counted'>): string => (p.target === null ? 'none chosen' : p.counted.from === 'judge' ? `${Math.round(p.target * 100)}% of those judged` : p.counted.from === 'load' && p.counted.number === 'errors' ? `${Math.round(p.target * 1000) / 10}% of calls` : String(p.target));

/** Why a point has no number here, or undefined when it can be counted. */
export function uncounted(p: Pick<Point, 'counted'>, judges: boolean): string | undefined {
  if (p.counted.from === 'not yet') return `Vantage cannot count it yet: ${p.counted.why}`;
  if (p.counted.from === 'judge' && !judges) return 'Vantage cannot count it on this hub: the hub holds no model credential for its judge';
  return undefined;
}

interface Row {
  readonly slug: string;
  readonly builtin: boolean;
  readonly costs: string;
  readonly counted: Counted;
  readonly better: Better;
  readonly target: number | null;
  readonly named_by: string;
  readonly fixed_by: string | null;
  readonly scope: string | null;
  readonly start_day: string;
  readonly start_n: number | null;
  readonly start_of: number | null;
  readonly start_note: string | null;
  readonly until: string | null;
}

const COLUMNS = "slug, builtin, costs, counted, better, target, named_by, fixed_by, scope, to_char(start_day, 'YYYY-MM-DD') as start_day, start_n, start_of, start_note, to_char(watch_until, 'YYYY-MM-DD') as until";

/** A kept row as a point; a shipped one takes its words and its count from code. */
function pointOf(r: Row): Point {
  const shipped = r.builtin ? BUILTIN.find((b) => b.slug === r.slug) : undefined;
  return {
    slug: r.slug,
    builtin: !!shipped,
    costs: shipped?.costs ?? r.costs,
    counted: shipped?.counted ?? r.counted,
    better: shipped?.better ?? r.better,
    target: r.target === null ? null : Number(r.target),
    namedBy: r.named_by,
    fixedBy: r.fixed_by,
    scope: r.scope,
    until: r.until,
    start: { day: r.start_day, value: r.start_n === null ? null : { n: Number(r.start_n), ...(r.start_of === null ? {} : { of: Number(r.start_of) }) }, note: r.start_note },
  };
}

/** Keeps a row for each point Vantage ships that the hub has none of yet. */
async function keepShipped(db: Db, orgId: string): Promise<void> {
  await db.query(
    `insert into friction_points (org_id, slug, builtin, costs, counted, better, target, named_by, fixed_by, start_day, start_n, start_of, start_note)
     select $1, b->>'slug', true, b->>'costs', b->'counted', b->>'better', (b->>'target')::float8, b->>'namedBy', b->>'fixedBy', greatest((b->>'day')::date, current_date - 1), (b->>'n')::float8, (b->>'of')::float8, b->>'note'
       from jsonb_array_elements($2::jsonb) b on conflict do nothing`,
    [orgId, JSON.stringify(BUILTIN.map((b) => ({ slug: b.slug, costs: b.costs, counted: b.counted, better: b.better, target: b.target, namedBy: b.namedBy, fixedBy: b.fixedBy, day: b.start.day, n: b.start.value?.n ?? null, of: b.start.value?.of ?? null, note: b.start.note })))],
  );
}

/** Every point of a hub: the shipped ones first, in their order, then the rest by when they were named. */
export async function pointsOf(db: Db, orgId: string): Promise<Point[]> {
  let rows = await db.query<Row>(`select ${COLUMNS} from friction_points where org_id = $1 order by created_at, slug`, [orgId]);
  if (BUILTIN.some((b) => !rows.some((r) => r.slug === b.slug))) {
    await keepShipped(db, orgId);
    rows = await db.query<Row>(`select ${COLUMNS} from friction_points where org_id = $1 order by created_at, slug`, [orgId]);
  }
  const order = (r: Row): number => {
    const i = BUILTIN.findIndex((b) => b.slug === r.slug);
    return r.builtin && i >= 0 ? i : BUILTIN.length;
  };
  return rows.sort((a, b) => order(a) - order(b)).map(pointOf);
}

/** One point of a hub, or undefined. */
export async function pointAt(db: Db, orgId: string, slug: string): Promise<Point | undefined> {
  return (await pointsOf(db, orgId)).find((p) => p.slug === slug);
}

/** Each measure the score keeps, which a point may be counted from. */
export const measures = (): readonly string[] => Object.values(MEASURE);

/** One point as a page's row: its number today and how it moved, over the days given, beside its target and its start. */
export interface PointRow {
  readonly slug: string;
  readonly costs: string;
  readonly today: string;
  readonly week: string;
  readonly trend: Trend;
  readonly target: string;
  readonly start: string;
  readonly startDay: string;
  readonly better: Better;
  readonly namedBy: string;
  readonly fixedBy: string | null;
  /** Why it has no number here; absent when it is counted. */
  readonly missing?: string;
  /** Today worse than its start. */
  readonly worse: boolean;
}

/** `against` holds the days to the start: the hub's sum is, one person's own days are not, so a person's row never reads as worse than a number that was never theirs. */
export function pointRows(points: readonly Point[], days: readonly Day[], judges: boolean, against: boolean): PointRow[] {
  return points.map((p) => {
    const today = days.length ? pointOn(p, days.at(-1)!) : null;
    const week = overDays(days.slice(-7).map((d) => pointOn(p, d)));
    const why = uncounted(p, judges);
    return {
      slug: p.slug,
      costs: p.costs,
      today: valueWords(today),
      week: valueWords(week),
      trend: why ? 'missing' : trendOf(p, days),
      target: targetWords(p),
      start: valueWords(p.start.value),
      startDay: p.start.day,
      better: p.better,
      namedBy: p.namedBy,
      fixedBy: p.fixedBy,
      ...(why ? { missing: why } : {}),
      worse: against && !!(week && isWorse(p, week)),
    };
  });
}
