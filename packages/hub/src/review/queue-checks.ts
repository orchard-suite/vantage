/** Queues a review's checks as it opens (VAN-3211): one for each finished screen, which a copy that runs Sprout looks at (check.ts). A plain count comes first, so a sprint that changed no screen starts no model. */
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { PLAN_ORDER, screensOf, SHIPPED_SQL, type ShippedItem } from './screens.ts';

export async function queueChecks(db: Db, orgId: string, planId: string): Promise<number> {
  const items = await db.query<ShippedItem>(`${SHIPPED_SQL} ${PLAN_ORDER}`, [orgId, planId]);
  const byKey = new Map(items.map((i) => [i.key, i.id]));
  const screens = [...(await screensOf(db, items)).values()].flat();
  if (!screens.length) return 0;
  await db.query(
    `insert into review_checks (id, org_id, plan_id, item_id, file_id, screen, n)
     select id, $1, $2, item, file, screen, n from unnest($3::text[], $4::text[], $5::text[], $6::text[]) with ordinality as q(id, item, file, screen, n)
     on conflict (plan_id, file_id) do nothing`,
    [orgId, planId, screens.map(() => `rc_${randomId(12)}`), screens.map((s) => byKey.get(s.after.item)!), screens.map((s) => s.after.file), screens.map((s) => s.name)],
  );
  return screens.length;
}
