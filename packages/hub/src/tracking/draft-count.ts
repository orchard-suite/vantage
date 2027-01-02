/**
 * What became of a kind's draft replies (VAN-3163 point 4): its `#drafts`
 * part. A draft sent as it was written is work an agent got right, one sent
 * changed shows what people fix, and one thrown away is work nobody wanted.
 * Each is counted by the type of its request.
 */
import { clockOf } from '../day.ts';
import type { Db } from '../db/db.ts';
import { NEWER, UNRETRACTED } from './note-sql.ts';

const DAY_MS = 86_400_000;
/** How far back the count looks. */
const COUNT_DAYS = 90;

interface Row {
  readonly type: string | null;
  readonly as_written: number;
  readonly changed: number;
  readonly thrown: number;
  readonly rewritten: number;
  readonly waiting: number;
}

/** How many draft replies on a kind's requests were sent as written, sent changed, thrown away, written again, or still wait. */
export async function draftsPart(db: Db, at: string, kindId: string, now = Date.now()): Promise<string> {
  const rows = await db.query<Row>(
    `select d.type, count(*) filter (where d.fate = 'as-written')::int as as_written, count(*) filter (where d.fate = 'changed')::int as changed,
            count(*) filter (where d.fate = 'thrown')::int as thrown, count(*) filter (where d.fate = 'rewritten')::int as rewritten, count(*) filter (where d.fate = 'waiting')::int as waiting
       from (select i.labels ->> 'type' as type,
                    coalesce((select o.data ->> 'sent' from item_events o where o.item_id = e.item_id and o.type = 'note-audience' and o.data ? 'sent' and (o.data ->> 'note')::bigint = e.position order by o.position limit 1),
                             case when not ${UNRETRACTED('e')} then 'thrown' when ${NEWER('e')} is not null then 'rewritten' else 'waiting' end) as fate
               from items i join item_events e on e.item_id = i.id and e.type in ('noted', 'moved') and e.data ? 'draft' and e.at > $2
              where i.kind_id = $1 and i.updated_at > $2) d
      group by d.type order by d.type nulls last`,
    [kindId, new Date(now - COUNT_DAYS * DAY_MS)],
  );
  const head = `${at} draft replies and what became of them, by type, for the last ${COUNT_DAYS} days (as of ${clockOf(now)}; guide#draft-replies)`;
  if (!rows.length) return `${head}: none was written`;
  return [`${head}:`, ...rows.map((r) => `  ${r.type ?? 'no type'}: ${r.as_written} sent as written, ${r.changed} sent changed, ${r.thrown} thrown away${r.rewritten ? `, ${r.rewritten} written again` : ''}, ${r.waiting} waiting for a Send`)].join('\n');
}
