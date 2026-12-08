/**
 * What a run hears on its beat (VAN-5017, VAN-3080): what people said and
 * did to it since its beat before. A note a person left on an item it
 * claims, or one anyone else addressed to the run (a steer), a step a
 * person finished that an item it claims waits on (VAN-3139), a person
 * stopping it on an item, and a person resuming it. Each is told once:
 * the beat keeps when it last told the run.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { keyed } from '../models/event-keys.ts';

/** What a beat tells its run of people's acts. */
export interface RunNews {
  readonly heard: readonly { readonly item: string; readonly by: string; readonly text: string }[];
  /** Steps a person closed that an item the run claims waits on: the item, the step, who, and their note. */
  readonly done: readonly { readonly item: string; readonly step: string; readonly by: string; readonly text: string | null }[];
  readonly stopped: readonly { readonly item: string; readonly by: string }[];
  readonly resumed: { readonly by: string; readonly items: readonly string[] } | null;
}

const PERSON = "coalesce(u.display_name, u.email, u.subject, 'a person')";
/** The run that held an item's claim just before an event `e`. */
const CLAIM_RUN = "(select c.data ->> 'run' from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position < e.position order by c.position desc limit 1)";
/** The releases of the items a run claimed (`$1` the organization, `$2` the run), each read by its item, as `e`; the fence keeps a time window outside from turning it into a scan of the window. */
const RELEASED = `(select distinct k.item_id from ${keyed('$1', "'claim-run:' || $2::text")} k) claimed
  cross join lateral (select * from item_events r where r.item_id = claimed.item_id and r.type = 'released' offset 0) e`;

/** The items a person stopped this run on since it last resumed, that nobody has claimed since. */
export async function stoppedOn(db: Db, orgId: string, run: string, since: Date | null): Promise<string[]> {
  const rows = await db.query<{ key: string }>(
    `select distinct i.key from ${RELEASED} join items i on i.id = e.item_id
      where e.data ->> 'how' = 'stopped' and e.at > coalesce($3::timestamptz, '-infinity'::timestamptz) and ${CLAIM_RUN} = $2
        and not exists (select 1 from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position > e.position)
      order by i.key`,
    [orgId, run, since],
  );
  return rows.map((r) => r.key);
}

/** What happened to a run since it was last told, and marks it told up to now. */
export async function newsOf(db: Db, orgId: string, run: string): Promise<RunNews> {
  const r = await maybe<{ told: Date | null; started: Date; resumed_at: Date | null; resumed_by: string | null; now: Date }>(db, 'select told_at as told, started_at as started, resumed_at, resumed_by, now() as now from runs where org_id = $1 and id = $2', [orgId, run]);
  if (!r) return { heard: [], done: [], stopped: [], resumed: null };
  const since = r.told ?? r.started;
  const heard = await db.query<{ item: string; by: string; text: string }>(
    `select i.key as item, ${PERSON} as by, e.data ->> 'text' as text
       from items i cross join lateral (select * from item_events n where n.item_id = i.id and n.type = 'noted' and (n.actor_kind in ('person', 'token') or (n.data ->> 'to' = $2 and n.run is distinct from $2)) offset 0) e left join users u on u.id = e.actor_id
      where i.org_id = $1 and i.claim_run = $2 and i.claim_until > now() and e.at > $3 and e.at <= $4 order by e.position limit 20`,
    [orgId, run, since, r.now],
  );
  // A step a person closed wakes the run whose claimed item waits on it (VAN-3139): its newest move, into done or parked, by a person.
  const done = await db.query<{ item: string; step: string; by: string; text: string | null }>(
    `select i.key as item, t.key as step, ${PERSON} as by, e.data ->> 'note' as text
       from items i join item_links l on l.item_id = i.id and l.rel = 'waits-on' join items t on t.id = l.target
       cross join lateral (select * from item_events m where m.item_id = t.id and m.type = 'moved' order by m.position desc limit 1) e left join users u on u.id = e.actor_id
      where i.org_id = $1 and i.claim_run = $2 and i.claim_until > now() and t.class in ('done', 'parked') and e.actor_kind in ('person', 'token') and e.at > $3 and e.at <= $4 order by e.at limit 20`,
    [orgId, run, since, r.now],
  );
  const stopped = await db.query<{ item: string; by: string }>(
    `select i.key as item, ${PERSON} as by from ${RELEASED} join items i on i.id = e.item_id left join users u on u.id = e.actor_id
      where e.data ->> 'how' = 'stopped' and e.at > $3 and e.at <= $4 and ${CLAIM_RUN} = $2 order by e.position`,
    [orgId, run, since, r.now],
  );
  let resumed: RunNews['resumed'] = null;
  if (r.resumed_at && r.resumed_at > since && r.resumed_at <= r.now) {
    const by = await maybe<{ label: string }>(db, `select ${PERSON} as label from users u where u.id = $1`, [r.resumed_by]);
    resumed = { by: by?.label ?? 'a person', items: await stoppedOn(db, orgId, run, null) };
  }
  await db.query('update runs set told_at = $3 where org_id = $1 and id = $2', [orgId, run, r.now]);
  return { heard, done, stopped, resumed };
}
