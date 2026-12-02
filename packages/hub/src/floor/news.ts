/**
 * What a run hears on its beat (VAN-5017, VAN-3080): what people said and
 * did to it since its beat before. A note a person left on an item it
 * claims (a steer), a person stopping it on an item, and a person resuming
 * it. Each is told once: the beat keeps when it last told the run.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';

/** What a beat tells its run of people's acts. */
export interface RunNews {
  readonly heard: readonly { readonly item: string; readonly by: string; readonly text: string }[];
  readonly stopped: readonly { readonly item: string; readonly by: string }[];
  readonly resumed: { readonly by: string; readonly items: readonly string[] } | null;
}

const PERSON = "coalesce(u.display_name, u.email, u.subject, 'a person')";
/** The run that held an item's claim just before an event `e`. */
const CLAIM_RUN = "(select c.data ->> 'run' from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position < e.position order by c.position desc limit 1)";

/** The items a person stopped this run on since it last resumed, that nobody has claimed since. */
export async function stoppedOn(db: Db, orgId: string, run: string, since: Date | null): Promise<string[]> {
  const rows = await db.query<{ key: string }>(
    `select distinct i.key from item_events e join items i on i.id = e.item_id
      where e.org_id = $1 and e.type = 'released' and e.data ->> 'how' = 'stopped' and e.at > coalesce($3::timestamptz, '-infinity'::timestamptz) and ${CLAIM_RUN} = $2
        and not exists (select 1 from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position > e.position)
      order by i.key`,
    [orgId, run, since],
  );
  return rows.map((r) => r.key);
}

/** What happened to a run since it was last told, and marks it told up to now. */
export async function newsOf(db: Db, orgId: string, run: string): Promise<RunNews> {
  const r = await maybe<{ told: Date | null; started: Date; resumed_at: Date | null; resumed_by: string | null; now: Date }>(db, 'select told_at as told, started_at as started, resumed_at, resumed_by, now() as now from runs where org_id = $1 and id = $2', [orgId, run]);
  if (!r) return { heard: [], stopped: [], resumed: null };
  const since = r.told ?? r.started;
  const heard = await db.query<{ item: string; by: string; text: string }>(
    `select i.key as item, ${PERSON} as by, e.data ->> 'text' as text from item_events e join items i on i.id = e.item_id left join users u on u.id = e.actor_id
      where e.org_id = $1 and e.type = 'noted' and e.actor_kind in ('person', 'token') and e.at > $3 and e.at <= $4 and i.claim_run = $2 and i.claim_until > now() order by e.position limit 20`,
    [orgId, run, since, r.now],
  );
  const stopped = await db.query<{ item: string; by: string }>(
    `select i.key as item, ${PERSON} as by from item_events e join items i on i.id = e.item_id left join users u on u.id = e.actor_id
      where e.org_id = $1 and e.type = 'released' and e.data ->> 'how' = 'stopped' and e.at > $3 and e.at <= $4 and ${CLAIM_RUN} = $2 order by e.position`,
    [orgId, run, since, r.now],
  );
  let resumed: RunNews['resumed'] = null;
  if (r.resumed_at && r.resumed_at > since && r.resumed_at <= r.now) {
    const by = await maybe<{ label: string }>(db, `select ${PERSON} as label from users u where u.id = $1`, [r.resumed_by]);
    resumed = { by: by?.label ?? 'a person', items: await stoppedOn(db, orgId, run, null) };
  }
  await db.query('update runs set told_at = $3 where org_id = $1 and id = $2', [orgId, run, r.now]);
  return { heard, stopped, resumed };
}
