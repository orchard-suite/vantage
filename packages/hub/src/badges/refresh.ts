/**
 * One person's badges, worked out again (VAN-5102): the groups of deeds
 * something touched, or every one when they were last read whole too long
 * ago, then what they add up to.
 */
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import type { ConversationEvent } from '../sprout/contract.ts';
import { readPrefs } from '../prefs/repo.ts';
import { addDeeds, keepGroup, someones, type Kept } from './keep.ts';
import { handsOn } from './hands-on.ts';
import { GROUPS } from './person-deeds.ts';
import { judge, type Award } from './judge.ts';
import { hoursOf, nights } from './nights.ts';
import { READ_KINDS, talkDeeds, type AskedOn, type Deed } from './talk-deeds.ts';
import { clearWeeks, trueWeek } from './weeks.ts';

export interface Waiting {
  readonly user_id: string;
  readonly org_id: string;
  readonly groups: readonly string[];
  readonly full_at: Date | null;
}

/** A person who does something is read whole again after this long, for what other people did to their work. */
const WHOLE_MS = 3_600_000;
/** Events read in one go from one talk. */
const TALK_PAGE = 2_000;

/** Asking how work is going counts for work that was going at that moment; every other deed stands as it was read. */
async function going(db: Db, deeds: readonly (Deed | AskedOn)[]): Promise<Kept[]> {
  const asked = deeds.flatMap((d) => ('item' in d ? [d.item] : []));
  const items = new Map(
    asked.length ? (await db.query<{ key: string; began: Date; since: Date; now: boolean }>("select key, began, state_since as since, class = 'in-progress' as now from item_rows where key = any($1::text[]) and began is not null", [asked])).map((r) => [r.key, r]) : [],
  );
  return deeds.flatMap((d) => {
    const at = new Date(d.at);
    if ('item' in d) {
      const item = items.get(d.item);
      if (!item || item.began > at || !(item.now || item.since > at)) return [];
    }
    return [{ deed: d.deed, thing: d.thing, at }];
  });
}

/** Reads what a person's talks with Sprout did since each was last read. */
async function readTalks(db: Db, userId: string): Promise<Kept[]> {
  const talks = await db.query<{ id: string; chief: boolean; seq: string; mine: boolean }>(
    'select c.id, c.day is not null as chief, coalesce(t.seq, 0) as seq, coalesce(t.mine, true) as mine from sprout_conversations c left join badge_talks t on t.conversation_id = c.id where c.user_id = $1 and c.job_run is null and c.seq > coalesce(t.seq, 0)',
    [userId],
  );
  const out: Kept[] = [];
  for (const talk of talks) {
    let { mine } = talk;
    let seq = Number(talk.seq);
    for (;;) {
      const upTo = await db.query<{ seq: string }>('select max(seq) as seq from (select seq from sprout_events where conversation_id = $1 and seq > $2 order by seq limit $3) x', [talk.id, seq, TALK_PAGE]);
      const end = Number(upTo[0]?.seq ?? 0);
      if (!end) break;
      const rows = await db.query<{ seq: string; at: Date; body: Record<string, unknown> }>("select seq, at, body from sprout_events where conversation_id = $1 and seq > $2 and seq <= $3 and body->>'kind' = any($4::text[]) order by seq", [talk.id, seq, end, [...READ_KINDS]]);
      const read = talkDeeds(
        talk,
        rows.map((r) => ({ ...r.body, seq: Number(r.seq), at: r.at.toISOString() }) as ConversationEvent),
        mine,
      );
      mine = read.mine;
      seq = end;
      out.push(...(await going(db, read.deeds)));
    }
    await db.query('insert into badge_talks (conversation_id, seq, mine) values ($1, $2, $3) on conflict (conversation_id) do update set seq = excluded.seq, mine = excluded.mine', [talk.id, seq, mine]);
  }
  return out;
}

/** Works one person's badges out again; answers what they newly hold. */
export async function refresh(db: Db, w: Waiting, log: Logger): Promise<Award[]> {
  const who = (await someones(db, [w.user_id])).get(w.user_id);
  const row = (await db.query<{ email: string | null }>('select email from users where id = $1', [w.user_id]))[0];
  if (!who || !row) return [];
  const now = Date.now();
  const whole = !w.full_at || now - w.full_at.getTime() >= WHOLE_MS;
  // When they first did a thing here by themselves, which is when they came.
  await db.query("update badge_people b set arrived_at = x.at from (select min(a.at) as at from audit a where a.org_id = $2 and split_part(a.who, ' ', 1) = $1 and a.surface not in ('worker', 'system')) x where b.user_id = $1 and b.arrived_at is null and x.at is not null", [w.user_id, w.org_id]);
  for (const g of GROUPS) if (whole || g.name === 'own' || w.groups.includes(g.name)) await keepGroup(db, who, (row.email ?? '').toLowerCase(), g);
  // The talk is read whole before its deeds are kept, so both land or neither does.
  await db.transaction(async (tx) => void (await addDeeds(tx, who, 'talks', await readTalks(tx, w.user_id))));
  const prefs = await readPrefs(db, w.user_id);
  await addDeeds(db, who, 'nights', await nights(db, w.org_id, w.user_id, hoursOf(prefs['sprout.cards'].week), who.zone));
  await addDeeds(db, who, 'hands-on', await handsOn(db, w.org_id, w.user_id));
  if (whole) {
    await addDeeds(db, who, 'weeks', [...(await clearWeeks(db, who)), ...(await trueWeek(db, who))]);
    await db.query('update badge_people set full_at = now() where user_id = $1', [w.user_id]);
  }
  const arrived = (await db.query<{ here: boolean }>('select arrived_at is not null as here from badge_people where user_id = $1', [w.user_id]))[0]?.here;
  const given = arrived ? await judge(db, w.org_id, w.user_id) : [];
  await db.query('update badge_people set judged_at = now() where user_id = $1', [w.user_id]);
  log.debug('badges.person', { userId: w.user_id, whole, given: given.length, ms: Date.now() - now });
  return given;
}
