/** What people turned Sprout back on, as the platform team reads it (ORC-4024): counts and kinds, never who, where, or in what words. corrections.ts keeps the rows. */
import { maybe, type Db } from '../db/db.ts';
import type { Rating } from './contract.ts';

/** The days a count covers, and is held against the same number before them (ORC-4024 point 8). */
export const COUNT_DAYS = 30;
/** The newest sentences shown under a kind, each said once. */
const SHOWN = 5;

/** One kind of correction over the last COUNT_DAYS, and the same number of days before them. */
export interface CorrectionKind {
  readonly id: string;
  readonly label: string;
  readonly times: number;
  readonly before: number;
  /** Of them, the ones whose answer got a thumbs down, which count twice in the order. */
  readonly downs: number;
  /** The day its last card was acted on or set aside, or the work that card became was done, whichever is later. */
  readonly dealt: string | null;
  /** Of them, the ones since then: all of them where no card was. */
  readonly since: number;
  /** The work its last card became is still open. */
  readonly working: boolean;
  /** The newest sentences, what was wrong and what was wanted. */
  readonly said: readonly string[];
}

export interface Corrections {
  /** Answers Sprout gave in the days, and the ones turned back, by a thumb or in words. */
  readonly answers: number;
  readonly turnedBack: number;
  readonly before: { readonly answers: number; readonly turnedBack: number };
  readonly ups: number;
  readonly downs: number;
  /** The kinds, the heaviest first. */
  readonly kinds: readonly CorrectionKind[];
}

/** SQL: a row that turned its answer back, by a thumb or in words. */
export const TURNED_BACK = "(k.corrects or k.rating = 'down')";

/** SQL: when a kind's (`g`) last card was dealt with, and whether the work it became is open. A card the hub itself ended was dealt with by nobody. */
const DEALT = `
  select max(greatest(i.state_since, w.at)) as at, coalesce(bool_or(w.open), false) as working
    from items i left join lateral (
      select max(x.state_since) as at, bool_or(x.class in ('not-started', 'in-progress')) as open from item_links l join items x on x.id = l.target where l.item_id = i.id and l.rel = 'became') w on true
   where i.org_id = g.org_id and i.labels ->> 'detector' = 'sprout-corrections' and i.labels ->> 'subject' = 'sprout:' || g.id and i.class not in ('not-started', 'in-progress')
     and not (i.class = 'parked' and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved' and e.actor_kind = 'system' and e.data ->> 'to' = i.state))`;

/** What people turned Sprout back on: counts and kinds, never who or in what words. */
export async function correctionsOf(db: Db, orgId: string, now = new Date()): Promise<Corrections> {
  const since = new Date(now.getTime() - COUNT_DAYS * 86_400_000);
  const before = new Date(now.getTime() - 2 * COUNT_DAYS * 86_400_000);
  const args = [orgId, since, before];
  const answers = await maybe<{ now: number; was: number }>(db, "select count(*) filter (where created_at >= $2)::int as now, count(*) filter (where created_at < $2)::int as was from sprout_turns where org_id = $1 and created_at >= $3 and outcome = 'done'", args);
  const k = await maybe<{ now: number; was: number; ups: number; downs: number }>(
    db,
    `select count(*) filter (where k.at >= $2 and ${TURNED_BACK})::int as now, count(*) filter (where k.at < $2 and ${TURNED_BACK})::int as was,
            count(*) filter (where k.at >= $2 and k.rating = 'up')::int as ups, count(*) filter (where k.at >= $2 and k.rating = 'down')::int as downs
       from sprout_corrections k where k.org_id = $1 and k.at >= $3 and (k.corrects or k.rating is not null)`,
    args,
  );
  const kinds = await db.query<Omit<CorrectionKind, 'said'> & { said: string[] | null }>(
    `select g.id, g.label, count(*) filter (where k.at >= $2)::int as times, count(*) filter (where k.at < $2)::int as before, count(*) filter (where k.at >= $2 and k.rating = 'down')::int as downs,
            to_char(d.at, 'YYYY-MM-DD') as dealt, count(*) filter (where k.at >= greatest($2, d.at))::int as since, d.working,
            (array_agg(k.said order by k.at desc) filter (where k.said is not null and k.at >= $2))[1:${SHOWN * 4}] as said
       from sprout_corrections k join sprout_correction_groups g on g.id = k.group_id cross join lateral (${DEALT}) d
      where k.org_id = $1 and k.at >= $3 and k.corrects
      group by g.id, g.label, d.at, d.working having count(*) filter (where k.at >= $2) > 0
      order by count(*) filter (where k.at >= $2) + count(*) filter (where k.at >= $2 and k.rating = 'down') desc, g.label`,
    args,
  );
  return {
    answers: answers?.now ?? 0,
    turnedBack: k?.now ?? 0,
    before: { answers: answers?.was ?? 0, turnedBack: k?.was ?? 0 },
    ups: k?.ups ?? 0,
    downs: k?.downs ?? 0,
    kinds: kinds.map((r) => ({ ...r, said: [...new Set(r.said)].slice(0, SHOWN) })),
  };
}

/** A stretch of time, its end left out. */
interface Stretch {
  readonly from: Date;
  readonly to: Date;
}

/** The thumbs under a stretch's answers, with the model that wrote each; none for one kept before the hub knew its answer by name. */
export async function thumbsIn(db: Db, orgId: string, s: Stretch): Promise<readonly { readonly rating: Rating; readonly model: string | null; readonly n: number }[]> {
  return db.query<{ rating: Rating; model: string | null; n: number }>(
    `select k.rating, t.model, count(*)::int as n from sprout_corrections k left join sprout_turn_rows t on t.conversation_id = k.conversation_id and t.turn = k.turn
      where k.org_id = $1 and k.at >= $2 and k.at < $3 and k.rating is not null group by 1, 2`,
    [orgId, s.from, s.to],
  );
}

/** What people turned back in a stretch: how many answers, the kinds of what was wrong with the heaviest first, and the newest sentences the hub wrote of them. */
export async function turnedBackIn(db: Db, orgId: string, s: Stretch, newest: number): Promise<{ readonly answers: number; readonly kinds: readonly { readonly label: string; readonly n: number }[]; readonly said: readonly { readonly said: string; readonly label: string | null; readonly at: Date }[] }> {
  const args = [orgId, s.from, s.to];
  const inside = 'k.org_id = $1 and k.at >= $2 and k.at < $3';
  const [all, kinds, said] = await Promise.all([
    maybe<{ n: number }>(db, `select count(*)::int as n from sprout_corrections k where ${inside} and ${TURNED_BACK}`, args),
    db.query<{ label: string; n: number }>(`select g.label, count(*)::int as n from sprout_corrections k join sprout_correction_groups g on g.id = k.group_id where ${inside} and k.corrects group by g.id, g.label order by 2 desc, 1`, args),
    db.query<{ said: string; label: string | null; at: Date }>(
      `select * from (select distinct on (k.said) k.said, g.label, k.at from sprout_corrections k left join sprout_correction_groups g on g.id = k.group_id where ${inside} and k.corrects and k.said is not null order by k.said, k.at desc) x order by at desc limit ${newest}`,
      args,
    ),
  ]);
  return { answers: all?.n ?? 0, kinds, said };
}
