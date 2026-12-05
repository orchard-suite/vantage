/**
 * The upgrade that keeps every rollup (VAN-3108). A parent once counted a
 * child whose `part-of` link named no share at the child's own `weight`;
 * now `weight` is its owner's review weight and a rollup reads the link's
 * share alone. Each such link takes the child's weight as its share, by
 * the hub's own `linked` event, so the number a rollup reads stays the
 * same and the history says where the share came from. It finds nothing
 * once every such link has its share.
 */
import type { Db } from '../db/db.ts';
import { append, HUB, stateById } from './store.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { itemTransaction } from './feed.ts';

const GOAL = (k: string): string => `coalesce(${k}.definition ->> 'root', ${k}.definition ->> 'base') = 'goal'`;

/** Copies each goal's weight onto its links up to goals that name no share; answers how many links it set. */
export async function backfillShares(db: Db): Promise<number> {
  const rows = await db.query<{ org_id: string; id: string; target: string }>(
    `select i.org_id, i.id, l.target
       from item_links l join items i on i.id = l.item_id join item_kinds k on k.id = i.kind_id
       join items t on t.id = l.target join item_kinds tk on tk.id = t.kind_id
      where l.rel = 'part-of' and l.share is null and ${GOAL('k')} and ${GOAL('tk')}
        and jsonb_typeof(i.labels -> 'weight') = 'number'
      order by i.org_id, i.id, l.target`,
  );
  const byOrg = new Map<string, { id: string; target: string }[]>();
  for (const r of rows) byOrg.set(r.org_id, [...(byOrg.get(r.org_id) ?? []), { id: r.id, target: r.target }]);
  let set = 0;
  for (const [orgId, links] of byOrg) {
    set += await itemTransaction(db, async (tx) => {
      let n = 0;
      for (const { id, target } of links) {
        const s = await stateById(tx, id, true);
        const weight = s?.labels['weight'];
        const link = s?.links.find((l) => l.rel === 'part-of' && l.target === target);
        if (!s || !link || link.share !== undefined || typeof weight !== 'number' || weight < 0 || weight > 100) continue;
        const kind = await kindById(tx, s.kindId);
        if (!kind) continue;
        const members = await membersOf(tx, orgId, kind.definition);
        await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'linked', rel: 'part-of', target, share: weight }, actor: HUB, key: undefined, answer: `${s.key} part-of its parent at a share of ${weight}, its weight before weight became its owner's review weight (VAN-3108)`, named: (x) => namedBy(kind.definition, x, members) });
        n++;
      }
      return n;
    });
  }
  return set;
}
