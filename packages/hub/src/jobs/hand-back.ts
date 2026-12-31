/**
 * Shipped work whose Done when still has an open line goes back to a
 * builder (VAN-3129, VAN-3131). The close-shipped job ticks what the hub
 * already holds proof for; what is left needs somebody to make it happen,
 * and a note asks nobody. So once its run ends, each item it was handed
 * that still stands shipped with a line open and nobody at it is started
 * for its owner, by the same start a person's press makes: in line behind
 * the two limits, held by a wait, and asked about after two tries that
 * gain nothing. An item a go holds already (its own, or one above it) is
 * the hub's to carry, and one its owner holds back from agents stays theirs.
 * An epic with a part still open is left alone: its start would start those
 * parts, which nobody asked for, and its own lines wait on them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { personPrincipal } from '../models/desk.ts';
import { factWhere } from '../tracking/facts.ts';
import { goesHolding, NOT_BUILDERS } from '../tracking/go.ts';
import { buildsFor, startItem } from '../tracking/start.ts';

/** Starts a builder on what one run on released work left open; answers the items it started. */
export async function handBack(ctx: AppContext, orgId: string, run: string): Promise<string[]> {
  const left = await ctx.db.query<{ key: string; owner: string; fire: string }>(
    `select i.key, i.owner_id as owner, f.id as fire
       from job_fires f cross join lateral jsonb_array_elements(f.cause -> 'released' -> 'items') x join items i on i.org_id = f.org_id and i.key = x ->> 'key' join item_kinds k on k.id = i.kind_id
      where f.org_id = $1 and f.run = $2 and ${factWhere('released')} and i.open_lines > 0 and i.owner_kind = 'user' and jsonb_array_length(i.questions) = 0
        and not i.held_back and coalesce(k.root, '') <> all(array[${NOT_BUILDERS.map((r) => `'${r}'`).join(', ')}]::text[])
        and not exists ${goesHolding('i.id')}
        and not (i.parent_id is null and exists (select 1 from items c where c.parent_id = i.id and c.class not in ('done', 'parked')))
      order by i.number`,
    [orgId, run],
  );
  const started: string[] = [];
  for (const l of left) {
    try {
      const owner = await personPrincipal(ctx.db, l.owner);
      if (!owner) continue;
      const p: Principal = { ...owner, surface: 'system', via: 'none' };
      if (!buildsFor(p, await findItem(ctx, p, l.key))) continue;
      const r = await startItem(ctx, p, l.key, false, `hand-back:${l.fire}:${l.key}`);
      if (r.status === 'done') started.push(l.key);
    } catch (err) {
      // A start with a warning open waits for its person: the item's page says which, with its fix.
      ctx.log.info('jobs.hand-back.refused', { item: l.key, run, error: err as Error });
    }
  }
  if (left.length) ctx.log.info('jobs.hand-back', { orgId, run, left: left.length, started: started.length });
  return started;
}
