/**
 * The horizon labels from before the horizon was worked out move into
 * plans (VAN-3211, Moving what exists). In each space, open work marked
 * now joins a draft plan named Now, owned by the space's owner, in the
 * order it held; for an epic, that is its open work in no plan. The move
 * runs nothing: the plan stays a draft until a person runs it. Work marked
 * next stays in the backlog and takes priority high where its kind has a
 * priority and it has none. Work marked later keeps its place. Every
 * label then goes, so the horizon reads only as the hub works it out. It
 * runs from the check's net, and finds nothing once every label is gone.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { personPrincipal } from '../models/desk.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { hasHorizon } from './horizon.ts';
import { kindById, rootOf } from './kinds.ts';
import { rankBetween } from './rank.ts';
import type { EventData } from './state.ts';
import { append, HUB, stateById } from './store.ts';
import { put } from './write.ts';

/** The title of the draft plan a space's work marked now joins. */
export const NOW_PLAN = 'Now';

const OPEN = `('not-started', 'in-progress')`;

/** Moves every space's horizon labels into plans and priorities, then takes them off. Answers how many items it changed. */
export async function moveHorizons(ctx: AppContext, orgId: string): Promise<number> {
  const spaces = await ctx.db.query<{ id: string; slug: string; owner: string | null }>(
    `select w.id, w.slug, w.owner_user_id as owner from workspaces w
      where w.org_id = $1 and exists (select 1 from item_rows i where i.workspace_id = w.id and i.labels ? 'horizon') order by w.slug`,
    [orgId],
  );
  let changed = 0;
  for (const w of spaces) {
    try {
      changed += await moveSpace(ctx, orgId, w);
    } catch (err) {
      ctx.log.warn('horizon.move.failed', { workspace: w.slug, error: err as Error });
    }
  }
  return changed;
}

async function moveSpace(ctx: AppContext, orgId: string, w: { id: string; slug: string; owner: string | null }): Promise<number> {
  // The work marked now that joins: open work in no plan, itself or, under an epic so marked, each open piece of work in no plan, in the order each held.
  const joining = await ctx.db.query<{ id: string }>(
    `with recursive marked as (select i.id, i.rank, i.key from item_rows i where i.workspace_id = $1 and i.discarded is null and i.class in ${OPEN} and i.labels ->> 'horizon' = 'now'),
       down (id, top, depth) as (select m.id, m.id, 0 from marked m
         union all select c.id, down.top, down.depth + 1 from down join item_rows c on c.parent_id = down.id and c.discarded is null where down.depth < 50)
     select x.id from (select distinct on (d.id) d.id, m.rank, m.key, x.rank as own, x.key as own_key from down d join marked m on m.id = d.top join item_rows x on x.id = d.id
                        join item_kinds k on k.id = x.kind_id
                       where x.class in ${OPEN} and x.plan_id is null and coalesce(k.root, '') <> all($2::text[])
                         and not exists (select 1 from item_rows c where c.parent_id = x.id and c.discarded is null)
                       order by d.id, d.depth) x
     order by x.rank nulls last, x.key, x.own nulls last, x.own_key`,
    [w.id, [...NOT_WORK]],
  );
  const plan = joining.length ? await nowPlan(ctx, orgId, w) : undefined;
  const held = await ctx.db.query<{ id: string }>(`select id from item_rows where workspace_id = $1 and labels ? 'horizon' order by key`, [w.id]);
  const joins = new Set(plan ? joining.map((r) => r.id) : []);
  return itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [...(plan ? [plan.id] : []), ...new Set([...joins, ...held.map((r) => r.id)])]);
    let rank = (await maybe<{ rank: string | null }>(tx, 'select max(plan_rank) as rank from item_rows where plan_id = $1', [plan?.id ?? null]))?.rank ?? '';
    let n = 0;
    for (const id of joins) {
      rank = rankBetween(rank, null);
      if (await event(tx, orgId, id, { type: 'planned', plan: { id: plan!.id, rank }, named: plan!.named }, `joined ${plan!.named}, its work marked now`)) n++;
    }
    // Work that keeps its label because no plan could be made for it keeps it until one can: the next net tries again.
    for (const { id } of held) {
      const s = await stateById(tx, id, true);
      if (!s || typeof s.labels['horizon'] === 'undefined') continue;
      if (s.labels['horizon'] === 'now' && !plan && joining.length && !s.discarded) continue;
      const kind = await kindById(tx, s.kindId);
      const priority = kind?.definition.labels.find((l) => l.name === 'priority' && l.type === 'choice' && l.choices?.includes('high'));
      const raise = s.labels['horizon'] === 'next' && s.class !== 'done' && s.class !== 'parked' && priority && s.labels['priority'] === undefined;
      const labels = { horizon: null, ...(raise ? { priority: 'high' } : {}) };
      if (await event(tx, orgId, id, { type: 'changed', labels }, raise ? 'priority high, its work marked next' : 'its horizon is worked out from its plan now')) n++;
    }
    return n;
  });
}

/** The space's open draft plan named Now, or one made now by the space's owner; none when the space has no owner who can make it. */
async function nowPlan(ctx: AppContext, orgId: string, w: { id: string; slug: string; owner: string | null }): Promise<{ id: string; named: string } | undefined> {
  const at = async (): Promise<{ id: string; named: string } | undefined> => {
    const r = await maybe<{ id: string; key: string; title: string }>(
      ctx.db,
      `select i.id, i.key, i.title from items i join item_kinds k on k.id = i.kind_id
        where i.workspace_id = $1 and k.root = 'plan' and i.class = 'not-started' and i.title = $2 order by i.created_at limit 1`,
      [w.id, NOW_PLAN],
    );
    return r ? { id: r.id, named: `${r.key} (${r.title})` } : undefined;
  };
  const found = await at();
  if (found) return found;
  const p = w.owner ? await personPrincipal(ctx.db, w.owner) : undefined;
  if (!p || p.orgId !== orgId) return undefined;
  const kept = await maybe<{ address: string }>(ctx.db, `select k.address from item_kinds k where k.workspace_id = $1 and k.root = 'plan' order by k.address limit 1`, [w.id]);
  await put(ctx, p, { kind: kept?.address ?? `${w.slug}/plans`, title: NOW_PLAN, owner: 'me' }, `horizon-move:${w.id}`).catch((err: Error) => {
    ctx.log.warn('horizon.move.plan-failed', { workspace: w.slug, error: err });
  });
  return at();
}

/** Appends one event to an item as the hub; false when the item is gone. */
async function event(tx: Db, orgId: string, id: string, data: EventData, why: string): Promise<boolean> {
  const s = await stateById(tx, id, true);
  const kind = s && (await kindById(tx, s.kindId));
  if (!s || !kind || (data.type === 'planned' && (s.plan || !hasHorizon(kind.definition) || rootOf(kind.definition) === 'plan'))) return false;
  const members = await membersOf(tx, orgId, kind.definition);
  await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key}: ${why}`, named: (x) => namedBy(kind.definition, x, members) });
  return true;
}
