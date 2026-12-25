/**
 * The shelf (VAN-3180): work its owner set aside comes back by itself when
 * its `shelf` label says, a day that came or an item that ended. The hub
 * takes the label off and moves the item back to the state it left, and
 * starts nothing: what was ready is ready again, and a sprint is a draft.
 * `owner`, or no label, waits for its owner's own hand.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { append, HUB, stateById } from './store.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import type { KindRow } from './kinds.ts';

/** How often the worker looks for work due off the shelf. */
export const SHELF_MS = 5 * 60_000;

/** The label that says what brings work set aside back. */
export const SHELF_LABEL = 'shelf';

const ASIDE = "exists (select 1 from jsonb_array_elements(k.definition -> 'states') s where s ->> 'id' = i.state and coalesce((s ->> 'aside')::boolean, false))";

/** Brings back each item set aside whose day came or whose item ended. Answers how many came back. */
export async function returnShelved(ctx: AppContext, orgId?: string, today = dayOf()): Promise<number> {
  const rows = await ctx.db.query<{ id: string; org_id: string; until: string; why: string }>(
    `select i.id, i.org_id, i.labels ->> 'shelf' as until,
            case when i.labels ->> 'shelf' ~ '^\\d{4}-\\d{2}-\\d{2}$' then 'day' else 'item' end as why
       from items i join item_kinds k on k.id = i.kind_id
      where i.labels ? 'shelf' and i.class = 'not-started' and ${ASIDE} and ($2::text is null or i.org_id = $2)
        and ((i.labels ->> 'shelf' ~ '^\\d{4}-\\d{2}-\\d{2}$' and (i.labels ->> 'shelf')::date <= $1::date)
          or exists (select 1 from items u where u.org_id = i.org_id and u.key = i.labels ->> 'shelf' and u.class in ('done', 'parked')))
      order by i.org_id, i.key`,
    [today, orgId ?? null],
  );
  let back = 0;
  for (const r of rows) {
    const done = await itemTransaction(ctx.db, async (tx) => {
      await lockItems(tx, [r.id]);
      const s = await stateById(tx, r.id, true);
      const kind = s && (await maybe<KindRow & { version: string | null }>(tx, 'select k.*, d.head_version_id as version from item_kinds k left join documents d on d.id = k.document_id where k.id = $1', [s.kindId]));
      if (!s || !kind || s.labels[SHELF_LABEL] !== r.until) return false;
      const def = kind.definition;
      if (!def.states.find((x) => x.id === s.state)?.aside) return false;
      // Back to the state it left, where the lifecycle draws that way back; else the first way back it draws.
      const ways = def.moves.filter((m) => m.from === s.state && def.states.find((x) => x.id === m.to)?.class === 'not-started');
      const way = ways.find((m) => m.to === s.enteredFrom) ?? ways[0];
      const to = way && def.states.find((x) => x.id === way.to);
      if (!to) return false;
      const members = await membersOf(tx, r.org_id, def);
      const named = (x: Parameters<typeof namedBy>[1]) => namedBy(def, x, members);
      const relabeled = await append(tx, { orgId: r.org_id, itemId: s.id, before: s, data: { type: 'relabeled', labels: { [SHELF_LABEL]: null }, version: kind.version ?? '' }, actor: HUB, key: undefined, answer: `${s.key} relabeled ${SHELF_LABEL} dropped: it came off the shelf`, named });
      const said = r.why === 'day' ? `its day, ${r.until}, came` : `${r.until} ended`;
      const note = `Off the shelf: ${said}. It is back in ${to.text ?? to.id}, in its place, and nothing started it.`;
      await append(tx, { orgId: r.org_id, itemId: s.id, before: relabeled, data: { type: 'moved', from: s.state, to: to.id, class: to.class, note }, actor: HUB, key: undefined, answer: `${s.key} came off the shelf: ${said}`, named });
      return true;
    });
    if (done) back++;
  }
  if (back) ctx.log.info('shelf.returned', { back });
  return back;
}
