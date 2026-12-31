/**
 * What a run hears on its beat (VAN-5017, VAN-3080): what people said and
 * did to it since its beat before. A note a person left on an item it
 * claims, or one anyone else addressed to the run (a steer), a step a
 * person finished that an item it claims waits on (VAN-3139), a person
 * stopping it on an item, and a person resuming it.
 *
 * Each is a kept row, written when it happens (VANW-6389, VAN-3123): a read
 * model folds the feed into `run_news`, and a resume writes its own row.
 * The beat hands a run's rows back and deletes them in the statement that
 * marks it alive, so each is told once and nothing is worked out on a beat.
 */
import type { Db } from '../db/db.ts';
import { keyed } from '../models/event-keys.ts';
import type { Model } from '../models/model.ts';

/** What a beat tells its run of people's acts. */
export interface RunNews {
  readonly heard: readonly { readonly item: string; readonly by: string; readonly text: string }[];
  /** Steps a person closed that an item the run claims waits on: the item, the step, who, and their note. */
  readonly done: readonly { readonly item: string; readonly step: string; readonly by: string; readonly text: string | null }[];
  readonly stopped: readonly { readonly item: string; readonly by: string }[];
  readonly resumed: { readonly by: string; readonly items: readonly string[] } | null;
  /** An administrator asked it to read its person's instructions again: they changed since it began. */
  readonly reread: { readonly by: string } | null;
}

const PERSON = "coalesce(u.display_name, u.email, u.subject, 'a person')";
/** The run that held an item's claim just before an event `e`, on the item `item`: its last claim, unless a release came after it. */
const CLAIM_RUN = (item: string): string =>
  `(select case when c.type = 'claimed' then c.data ->> 'run' end from item_events c where c.item_id = ${item} and c.type in ('claimed', 'released') and c.position < e.position order by c.position desc limit 1)`;
/** The claim run as a join, `c.run`, read once for each event. */
const CLAIMED = (item: string): string => `cross join lateral (select ${CLAIM_RUN(item)} as run) c`;

const COLUMNS = 'org_id, run, position, at, kind, item_id, step_id, actor_id, text';
/** What a run should hear, from the events `e` that `where` keeps: each note, closed step, and stop, with the run that hears it. */
const NEWS = (where: string): string => `
  select e.org_id, c.run, e.position, e.at, 'heard', e.item_id, null, e.actor_id, e.data ->> 'text' from item_events e ${CLAIMED('e.item_id')}
   where ${where} and e.type = 'noted' and c.run is not null and (e.actor_kind in ('person', 'token') or (e.data ->> 'to' = c.run and e.run is distinct from c.run))
  union all
  select e.org_id, c.run, e.position, e.at, 'done', l.item_id, e.item_id, e.actor_id, e.data ->> 'note' from item_events e join item_links l on l.rel = 'waits-on' and l.target = e.item_id ${CLAIMED('l.item_id')}
   where ${where} and e.type = 'moved' and e.data ->> 'class' in ('done', 'parked') and e.actor_kind in ('person', 'token') and c.run is not null
  union all
  select e.org_id, c.run, e.position, e.at, 'stopped', e.item_id, null, e.actor_id, null from item_events e ${CLAIMED('e.item_id')}
   where ${where} and e.type = 'released' and e.data ->> 'how' = 'stopped' and c.run is not null`;

/** How long untold news is kept for a run that never beats again. */
const KEEP_DAYS = 7;
/** How far back a rebuild reads the feed: a run lost longer than this takes nothing back (`takeBack`), so it has nothing left to hear. */
const REBUILD_DAYS = 1;

export const runNews: Model = {
  name: 'run-news',
  version: 1,
  async fold(tx, from, to) {
    await tx.query(`insert into run_news (${COLUMNS}) ${NEWS('e.position > $1 and e.position <= $2')}`, [from, to]);
    await tx.query(`delete from run_news where at < now() - make_interval(days => ${KEEP_DAYS})`);
  },
  async rebuild(tx, at) {
    // A resume is no part of the feed, so it stays; each run hears only what came after its last beat told it.
    await tx.query('delete from run_news where position is not null');
    await tx.query(
      `insert into run_news (${COLUMNS}) select n.* from (${NEWS(`e.position <= $1 and e.at > now() - make_interval(days => ${REBUILD_DAYS})`)}) n (${COLUMNS})
        where n.at > coalesce((select r.told_at from runs r where r.org_id = n.org_id and r.id = n.run), '-infinity'::timestamptz)`,
      [at],
    );
  },
};

/** A told row as the beat answers it: its kind, the item and step by key, who, and what they said. */
export interface ToldRow {
  readonly kind: 'heard' | 'done' | 'stopped' | 'resumed' | 'reread';
  readonly item: string | null;
  readonly step: string | null;
  readonly by: string;
  readonly text: string | null;
  readonly items: readonly string[] | null;
}

/**
 * The run's news as one JSON array, from `told`, a set of `run_news` rows
 * the statement it sits in deleted: each in the order it happened, by key,
 * with who did it. A row whose item is gone is left out.
 */
export const TOLD_SQL = (told: string): string =>
  `coalesce((select json_agg(json_build_object('kind', t.kind, 'item', i.key, 'step', s.key, 'by', ${PERSON}, 'text', t.text, 'items', t.items) order by t.at, t.id)
     from ${told} t left join items i on i.id = t.item_id left join items s on s.id = t.step_id left join users u on u.id = t.actor_id
    where t.kind in ('resumed', 'reread') or (i.key is not null and (t.kind <> 'done' or s.key is not null))), '[]'::json)`;

/** The beat's told rows as the news it answers. */
export function newsFrom(rows: readonly ToldRow[]): RunNews {
  const heard: { item: string; by: string; text: string }[] = [];
  const done: { item: string; step: string; by: string; text: string | null }[] = [];
  const stopped: { item: string; by: string }[] = [];
  let resumed: RunNews['resumed'] = null;
  let reread: RunNews['reread'] = null;
  for (const r of rows) {
    if (r.kind === 'heard') heard.push({ item: r.item!, by: r.by, text: r.text ?? '' });
    else if (r.kind === 'done') done.push({ item: r.item!, step: r.step!, by: r.by, text: r.text });
    else if (r.kind === 'stopped') stopped.push({ item: r.item!, by: r.by });
    else if (r.kind === 'reread') reread = { by: r.by };
    else resumed = { by: r.by, items: r.items ?? [] };
  }
  return { heard, done, stopped, resumed, reread };
}

/** Keeps a person's resume of a run as news its next beat hears, with the items it may take back. */
export async function keepResumed(db: Db, orgId: string, run: string, by: string, items: readonly string[]): Promise<void> {
  await db.query("insert into run_news (org_id, run, at, kind, actor_id, items) values ($1, $2, now(), 'resumed', $3, $4::text[])", [orgId, run, by, items]);
}

/** The releases of the items a run claimed (`$1` the organization, `$2` the run), each read by its item, as `e`; the fence keeps a time window outside from turning it into a scan of the window. */
const RELEASED = `(select distinct k.item_id from ${keyed('$1', "'claim-run:' || $2::text")} k) claimed
  cross join lateral (select * from item_events r where r.item_id = claimed.item_id and r.type = 'released' offset 0) e`;

/** The items a person stopped this run on since it last resumed, that nobody has claimed since. */
export async function stoppedOn(db: Db, orgId: string, run: string, since: Date | null): Promise<string[]> {
  const rows = await db.query<{ key: string }>(
    `select distinct i.key from ${RELEASED} join items i on i.id = e.item_id
      where e.data ->> 'how' = 'stopped' and e.at > coalesce($3::timestamptz, '-infinity'::timestamptz) and ${CLAIM_RUN('e.item_id')} = $2
        and not exists (select 1 from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position > e.position)
      order by i.key`,
    [orgId, run, since],
  );
  return rows.map((r) => r.key);
}
