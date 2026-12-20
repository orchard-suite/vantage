/**
 * The items an order carries (VAN-5049, VAN-3211), as one relation every
 * read of an order's items joins: each item it waits on, in the order the
 * person linked them, and in place of a plan it waits on, the plan's work
 * that builders take, in the plan's order. People's own work in a plan,
 * and the hub's own kinds, are no builder's: the order never carries them.
 * It imports nothing, so a page or a metric reads it without the store.
 */

/** The roots whose items no builder takes: a person works them, or nobody builds them. */
export const NOT_BUILDERS = ['task', 'people-work', 'follow-up', 'request', 'unknown', 'order', 'plan', 'goal', 'milestone', 'insight', 'proposal', 'risk'] as const;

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
