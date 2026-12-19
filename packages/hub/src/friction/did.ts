/**
 * What the hub did by itself, so no person had to (VAN-3195): the wording
 * fixes it made to records, the retired words it read and kept, the
 * findings it ended because they no longer held, and the finders it
 * turned off. Each line says how many, and how many of the fixes a person
 * changed again within a week, which is how an admin sees a fix that was
 * wrong. Read from the records' own history and the findings; nothing is
 * counted apart.
 */
import { qualifiedRef } from '@vantage/model';
import type { Db } from '../db/db.ts';

export interface HubDid {
  /** Wording fixes with one exact replacement: a superseded citation, a dropped related record, a retired name a file types. */
  readonly exact: number;
  /** Wording fixes the writing model made by meaning. */
  readonly byMeaning: number;
  /** Of both, the records a person changed again within a week of the hub's fix. */
  readonly changedAgain: number;
  /** Uses of a retired word the hub read and kept. */
  readonly kept: number;
  /** Findings the hub ended because they no longer held. */
  readonly ended: number;
  /** Finders the hub turned off itself, and those an admin did. */
  readonly offByHub: number;
  readonly offByAdmin: number;
  /** The newest fixes, for a reader who wants to look at one. */
  readonly latest: readonly { readonly record: string; readonly at: string; readonly line: string }[];
}

const FIX = '%The hub made this wording fix itself%';

/** What the hub did by itself from `from` on. */
export async function hubDid(db: Db, orgId: string, from: Date): Promise<HubDid> {
  const fixes = await db.query<{ exact: number; by_meaning: number; again: number }>(
    `select count(*) filter (where r.message not like '%by meaning%')::int as exact, count(*) filter (where r.message like '%by meaning%')::int as by_meaning,
            count(*) filter (where exists (select 1 from decision_revisions n where n.decision_id = r.decision_id and n.author_user_id is not null and n.created_at > r.created_at and n.created_at <= r.created_at + interval '7 days'))::int as again
       from decision_revisions r where r.org_id = $1 and r.author_user_id is null and r.surface = 'system' and r.message like $3 and r.created_at >= $2`,
    [orgId, from, FIX],
  );
  // Read through the findings whose state changed in the days asked, each with the hub's own move into that state: never the log by content (VAN-3122).
  const findings = await db.query<{ kept: number; ended: number }>(
    `select count(*) filter (where i.class = 'done' and e.note like 'The hub read where %')::int as kept,
            count(*) filter (where i.class = 'parked' and e.note like 'Fixed: %')::int as ended
       from items i join item_kinds k on k.id = i.kind_id
      cross join lateral (select m.data ->> 'note' as note from item_events m where m.item_id = i.id and m.type = 'moved' and m.actor_kind = 'system' and m.data ->> 'to' = i.state order by m.position desc limit 1) e
      where i.org_id = $1 and k.root = 'insight' and i.state_since >= $2`,
    [orgId, from],
  );
  const off = await db.query<{ by_hub: number; by_admin: number }>(
    `select count(*) filter (where reason like 'Turned off:%')::int as by_hub, count(*) filter (where reason like 'Turned off by an admin:%')::int as by_admin
       from finder_switches where org_id = $1 and off_at >= $2`,
    [orgId, from],
  );
  const latest = await db.query<{ prefix: string; number: number; created_at: Date; message: string }>(
    `select g.prefix, d.number, r.created_at, r.message from decision_revisions r join decisions d on d.id = r.decision_id join decision_registries g on g.id = d.registry_id
      where r.org_id = $1 and r.author_user_id is null and r.surface = 'system' and r.message like $3 and r.created_at >= $2 order by r.created_at desc limit 8`,
    [orgId, from, FIX],
  );
  return {
    exact: fixes[0]?.exact ?? 0,
    byMeaning: fixes[0]?.by_meaning ?? 0,
    changedAgain: fixes[0]?.again ?? 0,
    kept: findings[0]?.kept ?? 0,
    ended: findings[0]?.ended ?? 0,
    offByHub: off[0]?.by_hub ?? 0,
    offByAdmin: off[0]?.by_admin ?? 0,
    latest: latest.map((r) => ({ record: qualifiedRef(r.prefix, r.number), at: new Date(r.created_at).toISOString(), line: r.message })),
  };
}
