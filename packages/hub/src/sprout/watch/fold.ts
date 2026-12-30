/**
 * Counts each answer once into its day (VAN-3123): what the Sprout section
 * of Admin shows is read from these counts, never from the answers. Each
 * fold takes the rows no count holds yet, so a copy that stopped half way
 * leaves them to the next, and history is counted the same way.
 */
import type { AppContext } from '../../context.ts';
import type { Db } from '../../db/db.ts';
import { dayOf } from '../../day.ts';
import { didOf, HUB_APP } from './act-name.ts';
import { bucketOf } from './buckets.ts';
import type { StartPart } from './describe.ts';
import { noteProblems } from './problems.ts';

/** Rows one fold takes at most. */
const BATCH = 200;

interface TurnRow {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly created_at: Date;
  readonly run: string | null;
  readonly place: 'shared' | 'own';
  readonly model: string;
  readonly outcome: string;
  readonly why: string | null;
  readonly limit_hit: string | null;
  readonly cost_usd: string;
  readonly first_ms: number | null;
  readonly parts: Partial<Record<StartPart, number>>;
  readonly asked_from: string | null;
  readonly acts: Record<string, { calls: number; errors: number }>;
  readonly again: boolean;
  readonly input_tokens: number;
  readonly cache_read_tokens: number;
  readonly cache_write_tokens: number;
}

/** What is counted: each name is one family of keys in a day. */
export type What =
  | 'turn' | 'dead' | 'limit' | 'usd' | 'model' | 'from' | 'again' | 'outside' | 'place' | 'did' | 'tokens'
  | 'act' | 'job-act' | 'job-turn'
  /** The most at once in the day: chats open, and people waiting for a place. */
  | 'peak'
  | 'ms-first' | 'ms-place' | 'ms-machine' | 'ms-setup' | 'ms-think' | 'ms-model';

interface Tally {
  n: number;
  total: number;
}

/** One answer's counts, as `what` and `key` to how many and how much. */
function countsOf(t: TurnRow): [What, string, number, number][] {
  const usd = Number(t.cost_usd);
  const acts = Object.entries(t.acts);
  if (t.run !== null) return [['job-turn', t.outcome, 1, usd], ...acts.map(([k, c]): [What, string, number, number] => ['job-act', k, c.calls, c.errors])];
  const did = new Map<string, number>();
  for (const [k, c] of acts) {
    const got = didOf(k.slice(k.indexOf('/') + 1));
    if (got) did.set(got, (did.get(got) ?? 0) + c.calls - c.errors);
  }
  const ms = (what: What, n: number | null | undefined, model = ''): [What, string, number, number][] => (n === null || n === undefined ? [] : [[what, `${model}${bucketOf(n)}`, 1, n]]);
  return [
    ['turn', t.outcome, 1, usd],
    ['place', t.place, 1, 0],
    ...(t.outcome === 'failed' ? [['dead', t.why ?? 'other', 1, usd] as [What, string, number, number]] : []),
    ...(t.limit_hit ? [['limit', t.limit_hit, 1, 0] as [What, string, number, number]] : []),
    ...(t.model ? [['model', t.model, 1, usd] as [What, string, number, number]] : []),
    ...(t.asked_from ? [['from', t.asked_from, 1, 0] as [What, string, number, number]] : []),
    ...(t.again ? [['again', 'again', 1, 0] as [What, string, number, number]] : []),
    ...(acts.some(([k]) => !k.startsWith(`${HUB_APP}/`)) ? [['outside', 'outside', 1, 0] as [What, string, number, number]] : []),
    ...(t.input_tokens + t.cache_read_tokens + t.cache_write_tokens > 0 ? ([['tokens', 'read', 1, t.cache_read_tokens], ['tokens', 'fresh', 1, t.input_tokens + t.cache_write_tokens]] as [What, string, number, number][]) : []),
    ...[...did].filter(([, n]) => n > 0).map(([k, n]): [What, string, number, number] => ['did', k, n, 0]),
    ...acts.map(([k, c]): [What, string, number, number] => ['act', k, c.calls, c.errors]),
    ...ms('ms-first', t.first_ms),
    ...(t.first_ms !== null && t.model ? ms('ms-model', t.first_ms, `${t.model}|`) : []),
    ...ms('ms-place', t.parts.place),
    ...ms('ms-machine', t.parts.machine),
    ...ms('ms-setup', t.parts.setup),
    ...ms('ms-think', t.parts.think),
  ];
}

/** Adds counts to their days, in one order, so two folds at once never wait on each other in a ring. */
export async function addCounts(tx: Db, rows: readonly { readonly org: string; readonly day: string; readonly what: string; readonly key: string; readonly n: number; readonly total: number }[]): Promise<void> {
  if (!rows.length) return;
  await tx.query(
    `insert into sprout_day_counts (org_id, day, what, key, n, total)
     select org, day::date, what, key, n, total from jsonb_to_recordset($1::jsonb) as c(org text, day text, what text, key text, n int, total float8) order by org, day, what, key
     on conflict (org_id, day, what, key) do update set n = sprout_day_counts.n + excluded.n, total = sprout_day_counts.total + excluded.total`,
    [JSON.stringify(rows)],
  );
}

/** Folds what no count holds yet, at most one batch; answers how many answers it counted. */
export async function foldBatch(ctx: AppContext): Promise<number> {
  const { n, orgs } = await ctx.db.transaction(async (tx) => {
    const turns = await tx.query<TurnRow>(
      `select t.id, t.org_id, t.user_id, t.created_at, t.run, t.place, t.model, t.outcome, t.why, t.limit_hit, t.cost_usd, t.first_ms, t.parts, t.asked_from, t.acts, t.again, t.input_tokens, t.cache_read_tokens, t.cache_write_tokens
         from sprout_turn_rows t where not t.counted and not exists (select 1 from sprout_undescribed u where u.conversation_id = t.conversation_id)
        order by t.created_at limit ${BATCH} for update of t skip locked`,
    );
    if (!turns.length) return { n: 0, orgs: [] as string[] };
    const counts = new Map<string, Tally>();
    const people = new Map<string, Tally>();
    const add = (to: Map<string, Tally>, key: string, n: number, total: number): void => {
      const c = to.get(key) ?? { n: 0, total: 0 };
      to.set(key, { n: c.n + n, total: c.total + total });
    };
    for (const t of turns) {
      const day = dayOf(new Date(t.created_at));
      for (const [what, key, n, total] of countsOf(t)) add(counts, JSON.stringify([t.org_id, day, what, key]), n, total);
      if (t.run === null) add(people, JSON.stringify([t.org_id, day, t.user_id]), 1, Number(t.cost_usd));
    }
    await addCounts(tx, [...counts].map(([k, c]) => {
      const [org, day, what, key] = JSON.parse(k) as [string, string, string, string];
      return { org, day, what, key, ...c };
    }));
    await tx.query(
      `insert into sprout_person_days (org_id, day, user_id, turns, usd)
       select org, day::date, person, n, total from jsonb_to_recordset($1::jsonb) as c(org text, day text, person text, n int, total float8) order by org, day, person
       on conflict (org_id, day, user_id) do update set turns = sprout_person_days.turns + excluded.turns, usd = sprout_person_days.usd + excluded.usd`,
      [JSON.stringify([...people].map(([k, c]) => {
        const [org, day, person] = JSON.parse(k) as [string, string, string];
        return { org, day, person, ...c };
      }))],
    );
    await tx.query('update sprout_turn_rows set counted = true where id = any($1::text[])', [turns.map((t) => t.id)]);
    return { n: turns.length, orgs: [...new Set(turns.filter((t) => Object.values(t.acts).some((c) => c.errors > 0)).map((t) => t.org_id))] };
  });
  for (const org of orgs) await noteProblems(ctx, org);
  return n;
}

interface PersonRow {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly created_at: Date;
  readonly place: 'shared' | 'own';
  readonly model: string;
  readonly cost_usd: string;
  readonly chief: boolean;
  readonly acts: Record<string, { calls: number; errors: number }>;
}

/**
 * Adds each counted answer to its person's day, once: the apps it called,
 * the model it ran on, whether the daily chief gave it, and whether the hub
 * ran it. An answer on the person's own computer adds no dollars: its cost is
 * counted where that computer's work is. A mark of its own, so what was counted before these
 * counts were kept comes in the same way.
 */
export async function foldPeople(ctx: AppContext): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    const turns = await tx.query<PersonRow>(
      `select id, org_id, user_id, created_at, place, model, cost_usd, chief, acts from sprout_turn_rows where counted and not person_counted and run is null order by created_at limit ${BATCH} for update skip locked`,
    );
    if (!turns.length) return 0;
    const counts = new Map<string, Tally>();
    const add = (t: PersonRow, what: 'app' | 'model' | 'chief' | 'hub', key: string, n: number, total: number): void => {
      const k = JSON.stringify([t.org_id, dayOf(new Date(t.created_at)), t.user_id, what, key]);
      const c = counts.get(k) ?? { n: 0, total: 0 };
      counts.set(k, { n: c.n + n, total: c.total + total });
    };
    for (const t of turns) {
      for (const [act, c] of Object.entries(t.acts)) add(t, 'app', act.split('/')[0]!, c.calls, c.errors);
      const usd = t.place === 'own' ? 0 : Number(t.cost_usd);
      if (t.place !== 'own') add(t, 'hub', 'hub', 1, usd);
      if (t.model) add(t, 'model', t.model, 1, usd);
      if (t.chief) add(t, 'chief', 'chief', 1, usd);
    }
    await tx.query(
      `insert into sprout_person_counts (org_id, day, user_id, what, key, n, total)
       select org, day::date, person, what, key, n, total from jsonb_to_recordset($1::jsonb) as c(org text, day text, person text, what text, key text, n int, total float8) order by org, day, person, what, key
       on conflict (org_id, day, user_id, what, key) do update set n = sprout_person_counts.n + excluded.n, total = sprout_person_counts.total + excluded.total`,
      [JSON.stringify([...counts].map(([k, c]) => {
        const [org, day, person, what, key] = JSON.parse(k) as [string, string, string, string, string];
        return { org, day, person, what, key, ...c };
      }))],
    );
    await tx.query('update sprout_turn_rows set person_counted = true where id = any($1::text[])', [turns.map((t) => t.id)]);
    return turns.length;
  });
}

/** Folds until nothing waits. Counting is no part of the answer: a fold that fails is told and left to the next. */
export async function foldTurns(ctx: AppContext): Promise<void> {
  try {
    while ((await foldBatch(ctx)) === BATCH);
    while ((await foldPeople(ctx)) === BATCH);
  } catch (err) {
    ctx.log.error('sprout.watch.fold.failed', { error: err });
  }
}
