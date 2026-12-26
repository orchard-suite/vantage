/**
 * The items an order carries (VAN-5049, VAN-3211), as one relation every
 * read of an order's items joins: each item it waits on, in the order the
 * person linked them, and in place of a plan it waits on, the plan's work
 * that builders take, in the plan's order. People's own work in a plan,
 * and the hub's own kinds, are no builder's: the order never carries them.
 * It imports nothing, so a page or a metric reads it without the store.
 */

/** The label that marks an order a walk-in, a run's own hand-out (VAN-3172), and its value. */
export const WALK_IN = 'walk_in';
export const WALK_IN_YES = 'yes';

/** The roots whose items no builder takes: a person works them, or nobody builds them. */
export const NOT_BUILDERS = ['task', 'people-work', 'follow-up', 'request', 'unknown', 'order', 'plan', 'goal', 'milestone', 'insight', 'proposal', 'risk'] as const;

/** Whether a builder takes work built on this shipped kind: never a person's own work, an order, a plan, or a request. */
export const builderTakes = (root: string | null | undefined): boolean => !(NOT_BUILDERS as readonly string[]).includes(root ?? '');

/**
 * Whether the reader may hand an item to a builder from a row that names
 * it (VAN-5084): they write its space, and a builder takes its kind. A
 * list of work and an item's blocker row ask this one rule, and the press
 * itself is judged by the hub again.
 */
export const handsOut = (p: { readonly module?: unknown }, role: string | undefined, root: string | null | undefined): boolean => !p.module && role === 'author' && builderTakes(root);

/**
 * `(order_id, item_id, ord, rank)` for every order: `ord` is the place of
 * the link the order holds, and `rank` the item's place in the plan it
 * carries, empty for an item the order names itself. Use it as a subquery:
 * `join ${ORDER_ITEMS} oi on oi.order_id = o.id`. Order by `oi.ord, oi.rank collate "C"`.
 */
export const ORDER_ITEMS = `(select l.item_id as order_id, l.target as item_id, l.ord, ''::text as rank
     from item_links l join items t on t.id = l.target join item_kinds tk on tk.id = t.kind_id
    where l.rel = 'waits-on' and tk.root is distinct from 'plan'
   union all
   select l.item_id, x.id, l.ord, x.plan_rank
     from item_links l join items x on x.plan_id = l.target join item_kinds xk on xk.id = x.kind_id
    where l.rel = 'waits-on' and coalesce(xk.root, '') <> all(array[${NOT_BUILDERS.map((r) => `'${r}'`).join(', ')}]::text[]))`;

/** How long a run that went quiet has to come back before its item starts again. */
export const NUDGE_MINUTES = 10;

/**
 * SQL for whether a conversation a Start opened on the item (aliased `i`)
 * is live: a turn runs there or waits on its person, or a message waits to
 * begin one, on a machine that sleeps too. One that rests is not.
 */
export const START_LIVE = `exists (select 1 from sprout_conversations lc where lc.org_id = i.org_id and lc.item_id = i.id and lc.works = 'start' and lc.settled_at is null
  and (lc.state in ('working', 'waiting') or exists (select 1 from sprout_queue lq where lq.conversation_id = lc.id and lq.state in ('queued', 'taken'))))`;

/**
 * SQL for whether a builder is at the item (aliased `g`) of the open order
 * (aliased `o`): no question is open on it, and a live agent claim holds
 * it or a part of it, or its order started it in the last `NUDGE_MINUTES`
 * and nothing ended that start since: no run let go of it, it did not
 * fail, and its person neither stopped it nor pressed Start again. So a
 * builder on its way counts before it claims. The builders limit and the telemetry read this one rule.
 */
export const AT_WORK = `(jsonb_array_length(g.questions) = 0
  and ((g.claim_until > now() and g.claim_agent is not null)
       or exists (select 1 from item_links pl join items pt on pt.id = pl.item_id where pl.rel = 'part-of' and pl.target = g.id and pt.claim_until > now() and pt.claim_agent is not null)
       or exists (select 1 from item_events t where t.item_id = o.id and t.type = 'told' and t.data -> 'started' ? g.id and t.at > now() - make_interval(mins => ${NUDGE_MINUTES})
                    and not (g.key = any(string_to_array(coalesce(o.labels ->> 'paused', ''), ',')))
                    and not exists (select 1 from item_events v where v.item_id = o.id and v.type = 'told' and v.position > t.position and (v.data -> 'failed' ? g.id or v.data -> 'again' ? g.id))
                    and not exists (select 1 from item_events r where r.item_id = g.id and r.type in ('released', 'run-ended') and r.position > t.position))))`;

/** How far up an item's parents an order that holds it is looked for. */
const ORDER_DEPTH = 6;

/**
 * SQL for the ids of the open orders that hold the item whose id is the SQL
 * `id`: as an item the order carries, or as a part under one. A page and a
 * list read this one rule, so both say the same of an item in line.
 */
export const ordersHolding = (id: string): string =>
  `(with recursive up (id, depth) as (select ${id}::text, 0 union select pl.target, up.depth + 1 from item_links pl join up on pl.item_id = up.id where pl.rel = 'part-of' and up.depth < ${ORDER_DEPTH})
    select ho.id from items ho join item_kinds hk on hk.id = ho.kind_id
     where ho.class = 'in-progress' and hk.root = 'order' and exists (select 1 from ${ORDER_ITEMS} oi where oi.order_id = ho.id and oi.item_id in (select id from up)))`;
