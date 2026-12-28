/**
 * Where the time goes (VAN-3107): one hour or one day of the hub's work,
 * split by area, then by each kind of work, then down to the statement,
 * from the ledger's stacks. It reads three ways: by database time, by all
 * of the hub's time, and by how many statements were sent. The answer is
 * small whatever the hub did: an area keeps its widest work and folds the
 * rest into one block, and a block keeps its widest few statements.
 */
import type { AppContext } from '../context.ts';
import type { CheckState } from './checks.ts';
import { NO_AREA } from './load.ts';
import { count, said, took } from './signals.ts';
import { AREA_WORDS, type AreaName, type LoadView } from './view.ts';
import { AREAS, type Part } from './work.ts';

export const FLAME_BY = ['db', 'hub', 'statements'] as const;
export type FlameBy = (typeof FLAME_BY)[number];
export const BY_WORDS: Record<FlameBy, { readonly title: string; readonly of: string }> = {
  db: { title: 'Database time', of: 'database time' },
  hub: { title: 'Hub time', of: 'hub time' },
  statements: { title: 'Statements', of: 'statements' },
};

/** A block of work keeps this many of an area, at least this wide; the rest fold into one. */
const WORKS = { keep: 6, share: 0.02 };
/** A block wide enough shows what is inside it: this many, at least this wide. */
const INSIDE = { from: 0.04, keep: 3, share: 0.012 };
/** How many lines a block's table lists. */
const LINES = 4;
const SQL_SHOWN = 200;
const PART_WORDS: Record<Part | 'own', string> = { db: 'Database', pool: 'Waiting for a connection', files: 'File store', render: 'Drawing', search: 'Search', outbound: 'Calls out', own: "The hub's own code" };

export interface FlameLine {
  readonly what: string;
  readonly calls: string;
  readonly time: string;
  readonly rows: string;
}

export interface FlameWork {
  /** The work as the ledger names it. */
  readonly name: string;
  /** Its share of the whole, in percent. */
  readonly share: number;
  readonly state: CheckState;
  /** What is inside it, widest first, when it is wide enough to show: a statement or a part, each with its share of the whole. */
  readonly inside: readonly { readonly label: string; readonly share: number }[];
  readonly figures: readonly { readonly big: string; readonly small: string; readonly over?: boolean }[];
  /** Its statements, or its parts when the hub's time is read, widest first. */
  readonly lines: readonly FlameLine[];
}

export interface FlameArea {
  readonly area: string;
  readonly label: string;
  readonly share: number;
  readonly works: readonly FlameWork[];
  /** The work too narrow to show, as one block. */
  readonly more?: { readonly n: number; readonly share: number };
}

export interface Flame {
  readonly by: FlameBy;
  /** The first hour of what was read, and how many hours it spans. */
  readonly hour: string;
  readonly span: number;
  /** All of it, said: `1h 12m` or `48,210`. */
  readonly total: string;
  readonly areas: readonly FlameArea[];
  /** The widest block, which a page opens on. */
  readonly widest?: string;
}

export const flameBy = (v: string | undefined): FlameBy => ((FLAME_BY as readonly string[]).includes(v ?? '') ? (v as FlameBy) : 'db');

interface Sum {
  calls: number;
  ms: number;
  rows: number;
}
interface WorkSum {
  w: number;
  db: Sum;
  passes: number;
  inside: Map<string, Sum & { w: number }>;
}

const pct = (part: number, of: number): number => (of ? Number(((part / of) * 100).toFixed(1)) : 0);

/** When the hub first counted its work down to the statement, in milliseconds: hours before it have a bar and no blocks. Never, on a hub that has counted none. */
export async function countedSince(ctx: Pick<AppContext, 'dbRead'>): Promise<number> {
  const [first] = await ctx.dbRead.query<{ since: Date | null }>("select min(hour) as since from load_hours where kind = 'stack'");
  return first?.since ? new Date(first.since).getTime() : Infinity;
}

/** The hour a reading opens on when none is asked for: the fullest of those counted down to the statement, else the fullest. */
export function fullestHour(v: Pick<LoadView, 'hourly'>, since: number): string | undefined {
  const full = (from: number): string | undefined => {
    let best: { hour: string; ms: number } | undefined;
    for (const h of v.hourly) {
      const ms = AREAS.reduce((s, a) => s + h[a], 0);
      if (Date.parse(h.hour) >= from && (!best || ms > best.ms)) best = { hour: h.hour, ms };
    }
    return best?.hour;
  };
  return full(since) ?? full(0);
}

/** The stacks of the hours from `hour`, as a tree an agent or a page can hold. */
export async function loadFlame(ctx: Pick<AppContext, 'dbRead'>, v: Pick<LoadView, 'checks'>, by: FlameBy, hour: string, span = 1): Promise<Flame> {
  const hours = Array.from({ length: span }, (_, i) => new Date(Date.parse(hour) + i * 3_600_000));
  const rows = await ctx.dbRead.query<{ name: string; calls: number; ms: number; rows: number }>("select name, sum(calls)::float8 as calls, sum(ms)::float8 as ms, sum(rows)::float8 as rows from load_hours where kind = 'stack' and hour = any($1::timestamptz[]) group by name", [hours]);
  const areas = new Map<string, Map<string, WorkSum>>();
  for (const r of rows) {
    const [area = NO_AREA, work = '', part = '', detail = ''] = r.name.split('\t');
    const s: Sum = { calls: Number(r.calls), ms: Number(r.ms), rows: Number(r.rows) };
    const works = areas.get(area) ?? new Map<string, WorkSum>();
    areas.set(area, works);
    const sum = works.get(work) ?? { w: 0, db: { calls: 0, ms: 0, rows: 0 }, passes: 0, inside: new Map() };
    works.set(work, sum);
    if (part === 'own' && !detail) sum.passes += s.calls;
    if (part === 'db') {
      sum.db.calls += s.calls;
      sum.db.ms += s.ms;
      sum.db.rows += s.rows;
    }
    const w = by === 'hub' ? s.ms : part !== 'db' ? 0 : by === 'db' ? s.ms : s.calls;
    if (!w) continue;
    sum.w += w;
    const key = by === 'hub' ? part : detail;
    const k = sum.inside.get(key) ?? { calls: 0, ms: 0, rows: 0, w: 0 };
    k.calls += s.calls;
    k.ms += s.ms;
    k.rows += s.rows;
    k.w += w;
    sum.inside.set(key, k);
  }
  const total = [...areas.values()].reduce((t, works) => t + [...works.values()].reduce((x, s) => x + s.w, 0), 0);

  // Only the statements a shown block names are read, by id.
  const shown: { area: string; works: [string, WorkSum][]; rest: [string, WorkSum][]; w: number }[] = [...areas]
    .map(([area, works]) => {
      const list = [...works].filter(([, s]) => s.w > 0).sort((a, b) => b[1].w - a[1].w);
      const keep = list.filter(([, s], i) => i < WORKS.keep && (i === 0 || s.w >= total * WORKS.share));
      return { area, works: keep, rest: list.slice(keep.length), w: list.reduce((x, [, s]) => x + s.w, 0) };
    })
    .filter((a) => a.w > 0)
    .sort((a, b) => b.w - a.w);
  const top = (s: WorkSum): [string, Sum & { w: number }][] => [...s.inside].sort((a, b) => b[1].w - a[1].w);
  const ids = by === 'hub' ? [] : [...new Set(shown.flatMap((a) => a.works.flatMap(([, s]) => top(s).slice(0, LINES).map(([id]) => id))))].filter(Boolean);
  const sql = new Map(ids.length ? (await ctx.dbRead.query<{ id: string; sql: string }>('select id, sql from load_statements where id = any($1::text[])', [ids])).map((r) => [r.id, r.sql]) : []);
  const named = (key: string): string => (by === 'hub' ? (PART_WORDS[key as Part | 'own'] ?? key) : !key ? 'other statements' : (sql.get(key)?.slice(0, SQL_SHOWN) ?? `statement ${key}`));

  const checks = new Map(v.checks.filter((c) => c.work).map((c) => [c.work!, c]));
  const what = BY_WORDS[by].of;
  const each = (work: string): string => (work.startsWith('job:') ? 'run' : work.startsWith('loop:') || work.startsWith('listen:') ? 'pass' : 'call');
  const sayW = (w: number): string => (by === 'statements' ? count(w) : took(w));

  const out: FlameArea[] = shown.map((a) => ({
    area: a.area,
    label: a.area === NO_AREA ? 'No name' : (AREA_WORDS[a.area as AreaName]?.short ?? a.area),
    share: pct(a.w, total),
    works: a.works.map(([name, s]): FlameWork => {
      const c = checks.get(name);
      const held = c?.measures.find((m) => m.label === 'Share of database time');
      const one = each(name);
      const inside = top(s);
      const lines = inside.slice(0, LINES - 1);
      const rest = inside.slice(lines.length);
      const line = (label: string, k: Sum): FlameLine => ({ what: label, calls: count(k.calls), time: took(k.ms), rows: k.rows ? count(k.rows) : '' });
      const add = (list: readonly (Sum & { w: number })[]): Sum => list.reduce<Sum>((t, k) => ({ calls: t.calls + k.calls, ms: t.ms + k.ms, rows: t.rows + k.rows }), { calls: 0, ms: 0, rows: 0 });
      const every = span * 3_600_000;
      return {
        name,
        share: pct(s.w, total),
        state: c?.state ?? 'ok',
        inside: s.w >= total * INSIDE.from ? inside.filter(([, k], i) => i < INSIDE.keep && k.w >= total * INSIDE.share).map(([key, k]) => ({ label: named(key), share: pct(k.w, total) })) : [],
        figures: [
          { big: `${pct(s.w, total)}%`, small: `of ${what}.${by === 'db' && held?.budget ? ` Budget ${said(held.budget.at, 'percent')}.` : ''}`, ...(by === 'db' && held?.state === 'over' ? { over: true } : {}) },
          by === 'hub' ? { big: took(s.w), small: 'hub time' } : { big: took(s.db.ms), small: 'database time' },
          { big: count(s.passes), small: `${one === 'pass' ? 'passes' : `${one}s`}${s.passes > 1 && one === 'pass' ? `, one every ${took(every / s.passes)}` : ''}` },
          { big: s.passes ? said(s.db.calls / s.passes, 'count') : count(s.db.calls), small: s.passes ? `statements a ${one}` : 'statements' },
        ],
        lines: [...lines.map(([key, k]) => line(named(key), k)), ...(rest.length === 1 ? [line(named(rest[0]![0]), rest[0]![1])] : rest.length ? [line(`${rest.length} more ${by === 'hub' ? 'parts' : 'statements'}`, add(rest.map(([, k]) => k)))] : [])],
      };
    }),
    ...(a.rest.length ? { more: { n: a.rest.length, share: pct(a.rest.reduce((x, [, s]) => x + s.w, 0), total) } } : {}),
  }));
  // Widest first; areas of one width keep the ledger's order.
  const order = new Map<string, number>([...AREAS, NO_AREA].map((a, i) => [a, i]));
  const widest = out.flatMap((a) => a.works).sort((a, b) => b.share - a.share)[0]?.name;
  return { by, hour, span, total: sayW(total), areas: out.sort((a, b) => b.share - a.share || (order.get(a.area) ?? 9) - (order.get(b.area) ?? 9)), ...(widest ? { widest } : {}) };
}

/** The flame as nested lines of text, for the `load` text. */
export function flameText(f: Flame): string[] {
  if (!f.areas.length) return ['nothing counted in these hours'];
  const L: string[] = [];
  for (const a of f.areas) {
    L.push(`- ${a.label}: ${a.share}%`);
    for (const w of a.works) {
      L.push(`  - ${w.name}: ${w.share}%${w.state === 'over' ? ' (over budget)' : w.state === 'off' ? ' (outside its normal)' : ''}; ${w.figures.slice(1).map((x) => `${x.big} ${x.small}`).join('; ')}`);
      for (const l of w.lines) L.push(`    - ${l.what}: ${l.calls} calls, ${l.time}${l.rows ? `, ${l.rows} rows` : ''}`);
    }
    if (a.more) L.push(`  - ${a.more.n} more: ${a.more.share}%`);
  }
  return L;
}
