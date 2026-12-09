/**
 * Sprout's use as the catalog's `vantage_sprout_use` (ORC-0071 point 12):
 * one entity per whole day and per person, workspace, model, or skill, with
 * the counts each turn kept when it ended (sprout_turns) and each use of a
 * skill (sprout_skill_uses), and one per tool by its name. What the cache
 * saved is priced by the hub's table: the reads at the input price less the
 * cache's, less what writing the cache cost over plain input. No count reads
 * a conversation. Only whole
 * days go, the last 90 in the hub's zone, so a push sends what changed at
 * most once a day, and a day once sent never moves.
 */
import type { Db } from '../db/db.ts';
import { dayStart, instantOf, timeZone } from '../day.ts';
import { PREFIX } from './kinds.ts';
import type { Entity } from './inventory.ts';
import type { PriceTable } from '../revise/prices.ts';

/** How many whole days back the catalog holds. */
export const USE_DAYS = 90;

interface TurnRow {
  readonly day: string;
  readonly by: 'person' | 'workspace' | 'model';
  readonly name: string;
  readonly turns: number;
  readonly tool_calls: number;
  readonly tool_errors: number;
  readonly input_tokens: string;
  readonly output_tokens: string;
  readonly cache_read_tokens: string;
  readonly cache_write_tokens: string;
  readonly cost_usd: number;
  readonly cache_saved_usd: number;
  readonly wait_seconds: number | null;
  readonly wait_seconds_max: number | null;
  readonly cut_short: number;
  readonly failed: number;
  readonly stopped: number;
}

const round = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;

/** The first instant of a YYYY-MM-DD day in the hub's zone, so a query keeps the last days with `within`. */
const startOf = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  return instantOf(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)).toISOString();
};

/** The `vantage_sprout_use` entities of one organization, in a stable order. */
export async function sproutUseOf(db: Db, orgId: string, prices: PriceTable, now = new Date()): Promise<Entity[]> {
  const org = (await db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  const until = dayStart(now);
  const from = new Date(until.getTime() - USE_DAYS * 86_400_000);
  const args = [orgId, timeZone(), from, until];
  const models = await db.query<{ model: string }>('select distinct model from sprout_turns where org_id = $1 and created_at >= $2 and created_at < $3', [orgId, from, until]);
  // Per model, what a token read from the cache saves and what one written to it costs over plain input, in US dollars.
  const rates = Object.fromEntries(models.map(({ model }) => {
    const p = prices.of(model).price;
    return [model, [(p.input - p.cacheRead) / 1_000_000, (p.cacheWrite - p.input) / 1_000_000]];
  }));
  const turns = await db.query<TurnRow>(
    `with t as (
       select to_char(t.created_at at time zone $2, 'YYYY-MM-DD') as day, lower(u.email) as person, case when w.kind = 'area' then null else w.slug end as workspace, t.model, t.tools, t.tool_errors, t.input_tokens, t.output_tokens, t.cache_read_tokens, t.cache_write_tokens, t.cost_usd,
              t.cache_read_tokens * ($5::jsonb->t.model->>0)::float8 - t.cache_write_tokens * ($5::jsonb->t.model->>1)::float8 as saved, t.waited_ms, t.limit_hit, t.outcome
         from sprout_turns t join users u on u.id = t.user_id left join workspaces w on w.id = t.workspace_id
        where t.org_id = $1 and t.created_at >= $3 and t.created_at < $4)
     select day, case when grouping(person) = 0 then 'person' when grouping(workspace) = 0 then 'workspace' else 'model' end as by,
            coalesce(person, workspace, model) as name, count(*)::int as turns, sum(tools)::int as tool_calls, sum(tool_errors)::int as tool_errors,
            sum(input_tokens)::text as input_tokens, sum(output_tokens)::text as output_tokens, sum(cache_read_tokens)::text as cache_read_tokens, sum(cache_write_tokens)::text as cache_write_tokens,
            sum(cost_usd)::float8 as cost_usd, coalesce(sum(saved), 0)::float8 as cache_saved_usd, (avg(waited_ms) / 1000.0)::float8 as wait_seconds, (max(waited_ms) / 1000.0)::float8 as wait_seconds_max,
            count(*) filter (where limit_hit is not null)::int as cut_short, count(*) filter (where outcome = 'failed')::int as failed, count(*) filter (where outcome = 'stopped')::int as stopped
       from t group by grouping sets ((day, person), (day, workspace), (day, model))`,
    [...args, JSON.stringify(rates)],
  );
  const skills = await db.query<{ day: string; name: string; uses: number }>(
    `select to_char(created_at at time zone $2, 'YYYY-MM-DD') as day, namespace || ':' || name as name, count(*)::int as uses
       from sprout_skill_uses where org_id = $1 and created_at >= $3 and created_at < $4 group by 1, 2`,
    args,
  );
  const tools = await db.query<{ day: string; name: string; tool_calls: number; tool_errors: number }>(
    `select to_char(t.created_at at time zone $2, 'YYYY-MM-DD') as day, n.key as name, sum((n.value->>'calls')::int)::int as tool_calls, sum((n.value->>'errors')::int)::int as tool_errors
       from sprout_turns t cross join jsonb_each(t.tool_names) n where t.org_id = $1 and t.created_at >= $3 and t.created_at < $4 group by 1, 2`,
    args,
  );
  const entity = (day: string, by: string, name: string, fields: Record<string, number>): Entity => ({
    blueprint: `${PREFIX}sprout_use`,
    key: `${org}/${day}/${by}/${name}`,
    title: `${name}, ${day}`,
    fields: { day, day_start: startOf(day), by, name, ...fields },
    relations: {},
  });
  return [
    ...turns
      .filter((r) => r.name)
      .map((r) =>
        entity(r.day, r.by, r.name, {
          turns: r.turns,
          tool_calls: r.tool_calls,
          tool_errors: r.tool_errors,
          input_tokens: Number(r.input_tokens),
          output_tokens: Number(r.output_tokens),
          cache_read_tokens: Number(r.cache_read_tokens),
          cache_write_tokens: Number(r.cache_write_tokens),
          cost_usd: round(r.cost_usd, 4),
          cost_per_turn_usd: round(r.cost_usd / r.turns, 4),
          cache_saved_usd: round(r.cache_saved_usd, 4),
          ...(r.wait_seconds === null ? {} : { wait_seconds: round(r.wait_seconds, 1), wait_seconds_max: round(r.wait_seconds_max ?? 0, 1) }),
          cut_short: r.cut_short,
          failed: r.failed,
          stopped: r.stopped,
        }),
      ),
    ...skills.map((r) => entity(r.day, 'skill', r.name, { uses: r.uses })),
    ...tools.map((r) => entity(r.day, 'tool', r.name, { tool_calls: r.tool_calls, tool_errors: r.tool_errors })),
  ].sort((a, b) => a.key.localeCompare(b.key));
}
