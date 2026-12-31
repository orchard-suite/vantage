/**
 * What a person asked for beside what they got (VAN-3211): their request,
 * once the work it became shipped, with that work's own sentence and its
 * screens before and after. Read by the request's page for its askers alone;
 * anyone else reads the request as it stands.
 */
import { isAsker } from '../tracking/asker-shape.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { calendarDay, dayOf } from '../day.ts';
import { rootOf } from '../tracking/kinds.ts';
import { reachOf, visibleWhere, type Found } from '../tracking/access.ts';
import type { Showcase } from '../tracking/showcase-shape.ts';
import type { AskedGot } from './contract.ts';
import { saysOf } from './read.ts';
import { refTo, screensOf, type ShippedItem } from './screens.ts';

interface GotRow extends ShippedItem {
  /** The work the request became: the item itself, or the one it is a part of. */
  readonly work: string;
  readonly at: Date;
  readonly plan: string | null;
  readonly showcase: Showcase | null;
  readonly body: string | null;
}

/** What the reader's own finished request got, or nothing: it is not theirs, it is open, or it was answered in words alone. */
export async function askedGot(ctx: AppContext, p: Principal, f: Found, today: string = dayOf()): Promise<AskedGot | undefined> {
  if (rootOf(f.kind.definition) !== 'request' || f.item.class !== 'done' || !isAsker(f.item, p.userId) || p.viewAs) return undefined;
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  // The work it became names it as where it came from, or is its proof (VAN-3155); an epic's screens are on its parts.
  const rows = await ctx.dbRead.query<GotRow>(
    `with became as (select l.item_id as id from item_links l where l.target = $2 and l.rel = 'came-from'
                     union select l.target from item_links l where l.item_id = $2 and l.rel = 'proof')
     select i.id, i.key, i.title, w.slug as workspace, i.parent_id, i.ticks, coalesce(b.id, i.parent_id) as work, i.state_since as at, pl.title as plan, i.showcase, t.text as body
       from items i join workspaces w on w.id = i.workspace_id left join became b on b.id = i.id
       left join items pl on pl.id = i.plan_id left join item_bodies t on t.id = i.body_id
      where i.org_id = $1 and i.class = 'done' and (b.id is not null or i.parent_id in (select id from became)) and ${vis.sql} order by i.state_since, i.key`,
    [p.orgId, f.item.id, ...vis.params],
  );
  const work = rows.filter((r) => r.id === r.work);
  if (!work.length) return undefined;
  const screens = [...(await screensOf(ctx.dbRead, rows)).values()].flat();
  const plans = [...new Set(work.map((r) => r.plan))];
  return {
    shipped: calendarDay(dayOf(work.at(-1)!.at), today),
    ...(plans.length === 1 && plans[0] ? { plan: plans[0] } : {}),
    got: work.map((w) => {
      const keys = new Set(rows.filter((r) => r.work === w.id).map((r) => r.key));
      const says = saysOf(w);
      return { by: refTo(w), ...(says ? { says } : {}), screens: screens.filter((s) => keys.has(s.after.item)) };
    }),
  };
}
