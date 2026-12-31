/**
 * The askers of requests filed before a request told them each step
 * (VAN-3155 point 9): each watches theirs from here on, as a new one's
 * asker does from its filing (store.ts).
 */
import type { Db } from '../db/db.ts';
import { itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { append, HUB, stateById } from './store.ts';

/** Sets one request's asker to watch it, read again under its lock. Answers whether it did. */
async function watchOne(tx: Db, id: string): Promise<boolean> {
  const s = await stateById(tx, id, true);
  const def = s ? (await kindById(tx, s.kindId))?.definition : undefined;
  if (!s?.askerId || !def || s.discarded || s.watchers.includes(s.askerId)) return false;
  const members = await membersOf(tx, s.orgId, def);
  await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'watched', userId: s.askerId, asked: true }, actor: HUB, key: undefined, answer: `${s.key}: its asker hears each step`, named: (x) => namedBy(def, x, members) });
  return true;
}

/** Sets every request's asker to watch it, once: one who started or stopped a watch of it already chose, and an import set those it brought. Answers how many. */
export async function watchAsked(db: Db): Promise<number> {
  const rows = await db.query<{ id: string }>(
    `select i.id from items i join item_kinds k on k.id = i.kind_id
      where k.root = 'request' and i.asker_id is not null and i.asker_id not like 'app:%' and not (i.watchers ? i.asker_id)
        and not exists (select 1 from item_events e where e.item_id = i.id and e.type in ('watched', 'unwatched') and e.data->>'userId' = i.asker_id)
        and not exists (select 1 from item_events e where e.item_id = i.id and e.type = 'created' and e.actor_kind = 'import')
      order by i.org_id, i.number`,
  );
  let set = 0;
  for (const r of rows) if (await itemTransaction(db, (tx) => watchOne(tx, r.id))) set++;
  return set;
}
