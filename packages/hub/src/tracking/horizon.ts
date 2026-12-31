/**
 * The horizon (VAN-3211, One when): which work is now, next, or later.
 * Nobody sets it. Work in a running plan is now, in a draft plan is next,
 * and in no plan is later. An epic is never in a plan, so its horizon is
 * the nearest of its open work's. A plan, and what is not work a builder
 * or a person finishes (a goal, a risk, a proposal), has none.
 *
 * It is a kept fact (VAN-3123): `item_facts.horizon`, worked out when an
 * item's plan, its plan's state, or the work under it changes
 * (item-facts.ts). Every read takes it from there by `horizonSql`, so a
 * query still says `horizon: now`.
 */
import type { KindDef } from './kinds.ts';
import { rootOf } from './kinds.ts';
import { NOT_WORK } from '../forecast/not-work.ts';

/** The horizons, nearest first. */
export const HORIZONS = ['now', 'next', 'later'] as const;
export type Horizon = (typeof HORIZONS)[number];

/** Whether a kind's items have a horizon: every kind of work, never a plan, a goal, or a proposal. */
export const hasHorizon = (def: Pick<KindDef, 'base' | 'root'>): boolean => !(NOT_WORK as readonly string[]).includes(rootOf(def) ?? '');

/** The SQL list of the shipped kinds whose items have no horizon. */
const NONE = `array[${NOT_WORK.map((k) => `'${k}'`).join(', ')}]::text[]`;

/** How near a plan (aliased `pl`) puts its work: 1 when it runs, 2 when it is a draft not put away, else nothing. */
const NEARNESS = `case when pl.class = 'in-progress' then 1 when pl.class = 'not-started' and not exists (
    select 1 from item_kinds pk cross join jsonb_array_elements(pk.definition -> 'states') ps
     where pk.id = pl.kind_id and ps ->> 'id' = pl.state and coalesce((ps ->> 'aside')::boolean, false)) then 2 end`;

/** The most levels walked down from an epic: past any real tree, so a loop ends. */
const DEPTH = 50;

/**
 * The horizon of the item aliased `a`, worked out by the rule: the
 * nearest of its own plan's and every open item under it, else later;
 * null for an item of a kind with none. The one rule the kept fact is
 * worked out by, and what a read falls back on before it is kept. Each
 * plan is looked up by its id: a join could walk every item, once for each
 * item asked about.
 */
export const horizonRule = (a = 'i'): string =>
  `(case when coalesce((select hk.root from item_kinds hk where hk.id = ${a}.kind_id), '') = any(${NONE}) then null else (array['now', 'next', 'later'])[coalesce((
    select min((select ${NEARNESS} from item_rows pl where pl.id = held.id)) from (select ${a}.plan_id as id union (${UNDER_PLANS(`${a}.id`)})) held), 3)] end)`;
/** The SQL list of the plans that hold the open work under the item whose id is `id`, at any depth. */
export const UNDER_PLANS = (id: string): string => `with recursive down (id, depth) as (
      select c.id, 1 from item_rows c where c.parent_id = ${id} and c.discarded is null
      union all select c.id, down.depth + 1 from down join item_rows c on c.parent_id = down.id and c.discarded is null where down.depth < ${DEPTH})
    select w.plan_id from down join item_rows w on w.id = down.id where w.plan_id is not null and w.class not in ('done', 'parked')`;

/** The horizon of the item aliased `a`, from its kept fact, else by the rule; `kept` is the SQL that says the facts are kept. */
export const horizonFrom = (kept: string, a = 'i'): string => `(case when ${kept} then coalesce((select hf.horizon from item_facts hf where hf.item_id = ${a}.id), ${horizonRule(a)}) else ${horizonRule(a)} end)`;
