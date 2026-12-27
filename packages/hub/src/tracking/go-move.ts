/**
 * The orders from before the go become gos (VAN-3211, Moving what exists).
 * Each item an open order carried gets a go from the order's giver, with
 * the order's words, where it was written, and its seat; an item it held
 * past its wait, or paused, keeps that. A plan's order gives the plan's
 * builder work its go as the plan's. The order then closes, with a note
 * that says where its work went. Done and stopped orders keep their
 * history. It runs from the check's net, and finds nothing once every
 * open order moved.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { itemTransaction } from './feed.ts';
import { giveGo } from './go-give.ts';
import { NOT_BUILDERS, type GoGiven } from './go.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { append, HUB, stateById } from './store.ts';
import type { LabelValue } from './state.ts';

interface OpenOrder {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly body: string | null;
  readonly by: string | null;
  readonly labels: Record<string, LabelValue>;
}

interface Carried {
  readonly id: string;
  readonly key: string;
  readonly plan: string | null;
}

/** The items an order carried: each it waits on, and in place of a plan it waits on, the plan's builder work. */
async function carriedBy(db: Db, orderId: string): Promise<Carried[]> {
  return db.query<Carried>(
    `select t.id, t.key, null::text as plan from item_links l join items t on t.id = l.target join item_kinds tk on tk.id = t.kind_id
      where l.item_id = $1 and l.rel = 'waits-on' and tk.root is distinct from 'plan' and t.class in ('not-started', 'in-progress') and t.go is null
     union all
     select x.id, x.key, x.plan_id from item_links l join items x on x.plan_id = l.target join item_kinds xk on xk.id = x.kind_id
      where l.item_id = $1 and l.rel = 'waits-on' and coalesce(xk.root, '') <> all($2::text[]) and x.class in ('not-started', 'in-progress') and x.go is null`,
    [orderId, [...NOT_BUILDERS]],
  );
}

const keysIn = (v: LabelValue | undefined): Set<string> => new Set(typeof v === 'string' ? v.split(',').map((k) => k.trim()).filter(Boolean) : []);

/** Turns each open order of the organization into gos on its items, and closes it. Answers how many it moved. */
export async function moveOrders(ctx: AppContext, orgId: string): Promise<number> {
  const orders = await ctx.db.query<OpenOrder>(
    `select o.id, o.key, o.title, (select b.text from item_bodies b where b.id = o.body_id) as body, case when o.owner_kind = 'user' then o.owner_id else o.asker_id end as by, o.labels
       from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and k.root = 'order' and o.class in ('not-started', 'in-progress') order by o.created_at`,
    [orgId],
  );
  let moved = 0;
  for (const o of orders) {
    try {
      await moveOne(ctx, orgId, o);
      moved++;
    } catch (err) {
      ctx.log.warn('go.move.failed', { order: o.key, error: err as Error });
    }
  }
  return moved;
}

async function moveOne(ctx: AppContext, orgId: string, o: OpenOrder): Promise<void> {
  const items = await carriedBy(ctx.db, o.id);
  const past = keysIn(o.labels['past']);
  const paused = keysIn(o.labels['paused']);
  const words = (o.body?.trim() || o.title).slice(0, 2_000);
  const base: Omit<GoGiven, 'by'> = {
    ...(typeof o.labels['from'] === 'string' ? { from: o.labels['from'] } : {}),
    words,
    ...(typeof o.labels['seat'] === 'string' && o.labels['seat'].trim() ? { seat: o.labels['seat'].trim() } : {}),
    ...(o.labels['walk_in'] === 'yes' ? { walkIn: true as const } : {}),
  };
  await itemTransaction(ctx.db, async (tx) => {
    if (o.by)
      for (const i of items) {
        await giveGo(tx, orgId, i.id, { ...base, by: o.by, ...(i.plan ? { plan: i.plan } : {}), ...(past.has(i.key) ? { past: true as const } : {}) }, HUB);
        if (paused.has(i.key)) await append(tx, await pausedEvent(tx, orgId, i.id));
      }
    const s = await stateById(tx, o.id, true);
    const kind = s && (await kindById(tx, s.kindId));
    const to = kind?.definition.moves.find((m) => m.from === s?.state && kind.definition.states.find((x) => x.id === m.to)?.class === 'done')?.to;
    if (!s || !kind || !to) return;
    const members = await membersOf(tx, orgId, kind.definition);
    const note = items.length ? `Each item it carried now has a go of its own, with this order's words: ${items.map((i) => i.key).join(', ')}.` : 'It carried no open work; work starts with a go on each item now.';
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: 'done', note }, actor: HUB, key: undefined, answer: `${s.key} closed: ${note}`, named: (x) => namedBy(kind.definition, x, members) });
  });
}

/** The event that keeps an item paused, as it was in its order. */
async function pausedEvent(tx: Db, orgId: string, itemId: string): Promise<Parameters<typeof append>[1]> {
  const s = (await stateById(tx, itemId, true))!;
  const kind = (await kindById(tx, s.kindId))!;
  const members = await membersOf(tx, orgId, kind.definition);
  return { orgId, itemId, before: s, data: { type: 'go-kept', paused: true }, actor: HUB, key: undefined, answer: `${s.key}: paused, as it was in its order`, named: (x) => namedBy(kind.definition, x, members) };
}
