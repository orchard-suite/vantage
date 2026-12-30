/**
 * A person's friction score from history (VAN-3196): every measure but the
 * day's cards, worked out for a stretch of days in the person's time zone
 * and kept in `person_days`, so the page and the text read rows and never
 * count (VAN-3123). A worker pass keeps today and yesterday, and works out
 * every day it keeps the first time it meets a person, and again when what
 * is counted changes.
 */
import { createHash } from 'node:crypto';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { zoneOf } from '../jobs/fire.ts';
import { clockIn } from '../day.ts';
import { NO_WORK } from '../tracking/commit-words.ts';
import { CARD } from './cards.ts';
import { personRows } from '../models/person-events.ts';
import { TURNED_BACK } from '../sprout/corrections-read.ts';

/** How many days of score the hub keeps. */
export const KEPT_DAYS = 90;
/** How often a worker keeps today's and yesterday's counts. */
export const SCORE_MS = 5 * 60_000;

/** The measures history gives, each kept by day and part. */
export const MEASURE = {
  /** Turns the person started, which they typed: no hub wake, no prompt another agent sent. */
  typed: 'typed',
  /** Questions the agent asked in those turns through its question tool, where the turn says. */
  asked: 'asked',
  /** How many of the typed turns said how many questions they asked: the rate's own count of messages. */
  told: 'told',
  /** Questions asked of the person on items, by what they ask. */
  itemAsked: 'item-asked',
  /** Steps asked of the person, by what each needs of them: their sign-in, an act, their hands, or unnamed before steps said. A question for a fact only they hold is a question, never a step. */
  step: 'step',
  /** Steps asked of the person that ended, by how: the hub found it done, the side that asked tried it and saw it done, they said they did it, they said why they cannot, or the side that asked took it back. */
  stepEnded: 'step-ended',
  /** Of those, the ones seen done with nobody's word, by the sight that saw it and what woke the look, as `sight/woke`. */
  stepSeen: 'step-seen',
  /** Items the person or their agents filed, by the kind's root. */
  filed: 'filed',
  /** Of those, the ones closed the day they were filed. */
  sameDay: 'same-day',
  /** Commits the person's sessions made, a merge and a release left out, and of them the ones that name an item or a feature: how much of the code has a trail (VAN-3201). */
  changed: 'changed',
  changeNamed: 'change-named',
  /** How the claims runs made for the person ended. */
  run: 'run',
  /** Waits linked late (VAN-3218): a wait between two items one conversation filed, linked only after the person had spoken in it again. What had to be done first was not on the hub when the agent's turn ended. */
  lateWait: 'late-wait',
  /** Answers Sprout gave the person, and of them the ones they turned back, by a thumb or in what they wrote next (ORC-4024). */
  answered: 'answered',
  corrected: 'corrected',
  /** Each friction point counted from item history or by the judge, by its slug: the count, or the cards the judge said yes to. */
  point: 'point',
  /** Each judged point, by its slug: the cards the judge read. */
  pointOf: 'point-of',
} as const;

/** The measure that says what a person's days were kept with: its part is the stamp of what was counted then. No point counts from it. */
const KEPT = 'kept';

/**
 * What an organization's days count, as a stamp: every measure history
 * gives, and each of its points counted from history. A person whose days
 * were kept under another stamp is counted again from the first day kept,
 * so a count that is new reads its real number on the days before it was
 * added, never zero.
 */
export async function stampOf(db: Db, orgId: string): Promise<string> {
  const points = await db.query<{ slug: string; counted: string }>(`select slug, counted::text as counted from friction_points where org_id = $1 and counted->>'from' = 'history' order by slug`, [orgId]);
  return createHash('sha256').update(JSON.stringify([Object.values(MEASURE), points.map((r) => [r.slug, r.counted])])).digest('hex').slice(0, 12);
}

/** A point counted from item history (points.ts): the events of one type whose data holds each field named, asked of the person or made by them. */
interface HistoryCount {
  readonly from: 'history';
  readonly event: string;
  readonly where?: Readonly<Record<string, string>>;
  readonly whose: 'to' | 'by';
}

/** A kept count: one day, one measure, one part. */
export interface DayCount {
  readonly day: string;
  readonly measure: string;
  readonly part: string;
  readonly n: number;
}

/** The person's events, found by the read model and read from the log by position (VAN-3122). */
const PERSON = personRows('$1', '$2');

const DAY = (col: string): string => `to_char((${col} at time zone $3)::date, 'YYYY-MM-DD')`;

/** Every count history gives for a person from `from` on: their turns, the questions and steps asked of them, what they filed, and how their runs ended. */
export async function historyCounts(db: Db, orgId: string, userId: string, zone: string, from: Date): Promise<DayCount[]> {
  const args = [orgId, userId, zone, from];
  const turns = await db.query<{ day: string; typed: number; told: number; asked: number }>(
    `select ${DAY('started_at')} as day, count(*)::int as typed, count(asked)::int as told, coalesce(sum(asked), 0)::int as asked
       from journal_turns where org_id = $1 and user_id = $2 and started_at >= $4 and not woken group by 1`,
    args,
  );
  const asked = await db.query<{ day: string; part: string; kind: string | null; n: number }>(
    `select ${DAY('p.at')} as day,
            case when data->>'asks' in ('ruling', 'choice', 'yours', 'yes') then data->>'asks' when data->>'step' = 'true' then 'yours'
                 when actor_kind = 'agent' then 'unsorted' when actor_kind in ('person', 'token') then 'person' else 'hub' end as part,
            case when data->>'step' = 'true' then coalesce(data->>'needs', 'unnamed') end as kind,
            count(*)::int as n
       from ${PERSON} p join item_events e using (position) where p.role = 'to' and p.type = 'asked' and p.at >= $4
      group by 1, 2, 3`,
    args,
  );
  // How the person's steps ended, from the rows the step model keeps (VAN-3122).
  const stepsEnded = await db.query<{ day: string; part: string; n: number }>(`select ${DAY('at')} as day, how as part, count(*)::int as n from step_ends where org_id = $1 and user_id = $2 and at >= $4 group by 1, 2`, args);
  const stepsSeen = await db.query<{ day: string; part: string; n: number }>(`select ${DAY('at')} as day, via || '/' || coalesce(woke, 'asked') as part, count(*)::int as n from step_ends where org_id = $1 and user_id = $2 and at >= $4 and via is not null group by 1, 2`, args);
  const filed = await db.query<{ day: string; part: string; n: number; same: number }>(
    `select ${DAY('e.at')} as day, coalesce(k.root, 'item') as part, count(*)::int as n,
            count(*) filter (where i.class = 'done' and (i.state_since at time zone $3)::date = (e.at at time zone $3)::date)::int as same
       from ${PERSON} p join item_events e using (position) join item_rows i on i.id = e.item_id join item_kinds k on k.id = e.kind_id
      where p.role = 'by' and p.type = 'created' and p.at >= $4
      group by 1, 2`,
    args,
  );
  // A run's claim ends by itself, or a person stops it; a person letting go of their own hold is no run.
  const ended = await db.query<{ day: string; part: string; n: number }>(
    `select ${DAY('p.at')} as day, case when data->>'how' = 'finished' then 'finished' else 'stopped' end as part, count(*)::int as n
       from ${PERSON} p join item_events e using (position) where p.role = 'for' and p.type = 'released' and p.at >= $4 and (actor_kind not in ('person', 'token') or data->>'how' = 'stopped')
      group by 1, 2`,
    args,
  );
  // A claim is a restart when the item's claim before it was another run's, and ended unfinished.
  const restarted = await db.query<{ day: string; n: number }>(
    `select ${DAY('c.at')} as day, count(*)::int as n
       from ${PERSON} pc join item_events c using (position)
       cross join lateral (select r.data->>'how' as how from item_events r where r.org_id = c.org_id and r.item_id = c.item_id and r.type = 'released' and r.position < c.position order by r.position desc limit 1) r
       cross join lateral (select p.data->>'run' as run from item_events p where p.org_id = c.org_id and p.item_id = c.item_id and p.type = 'claimed' and p.position < c.position order by p.position desc limit 1) p
      where pc.role = 'for' and pc.type = 'claimed' and pc.at >= $4 and r.how is distinct from 'finished' and p.run is distinct from c.data->>'run'
      group by 1`,
    args,
  );
  const sentBack = await db.query<{ day: string; n: number }>(
    `select ${DAY('coalesce(sent_back_at, last_at)')} as day, count(*)::int as n from runs
      where org_id = $1 and user_id = $2 and sent_back is not null and coalesce(sent_back_at, last_at) >= $4 group by 1`,
    args,
  );
  // A wait is late when both its items were filed by one conversation, and the person started a turn in it after the later one was filed and before the link. An item's first event is its filing.
  const lateWaits = await db.query<{ day: string; n: number }>(
    `select ${DAY('p.at')} as day, count(*)::int as n
       from ${PERSON} p join item_events l using (position)
       cross join lateral (select c.run, c.at from item_events c where c.org_id = l.org_id and c.item_id = l.item_id order by c.position limit 1) a
       cross join lateral (select c.run, c.at from item_events c where c.org_id = l.org_id and c.item_id = l.data->>'target' order by c.position limit 1) b
      where p.role = 'by' and p.type = 'linked' and p.at >= $4 and l.data->>'rel' = 'waits-on' and a.run is not null and a.run = b.run
        and exists (select 1 from journal_turns t where t.org_id = $1 and t.user_id = $2 and t.conversation = a.run and not t.woken
                     and t.started_at > greatest(a.at, b.at) and t.started_at <= l.at)
      group by 1`,
    args,
  );
  // A commit two runs report is one change; one kept before commits said what they name is not counted.
  const changed = await db.query<{ day: string; made: number; named: number }>(
    `select ${DAY('c.at')} as day, count(*)::int as made, count(*) filter (where c.names)::int as named
       from (select left(rc.sha, 7) as sha, min(rc.at) as at, bool_or(cardinality(rc.work) + cardinality(rc.features) > 0) as names
               from run_commits rc join runs r on r.org_id = rc.org_id and r.id = rc.run_id
              where rc.org_id = $1 and r.user_id = $2 and rc.at >= $4 and rc.title is not null and rc.title !~ '${NO_WORK.source}'
              group by 1) c
      group by 1`,
    args,
  );
  const answered = await db.query<{ day: string; n: number }>(`select ${DAY('created_at')} as day, count(*)::int as n from sprout_turns where org_id = $1 and user_id = $2 and created_at >= $4 and outcome = 'done' group by 1`, args);
  const corrected = await db.query<{ day: string; n: number }>(`select ${DAY('k.at')} as day, count(*)::int as n from sprout_corrections k where k.org_id = $1 and k.user_id = $2 and k.at >= $4 and ${TURNED_BACK} group by 1`, args);
  // Each point counted from item history, and what the hub's judge read for the person (VAN-3196).
  const pointed: { day: string; part: string; n: number }[] = [];
  const history = await db.query<{ slug: string; counted: HistoryCount }>(`select slug, counted from friction_points where org_id = $1 and counted->>'from' = 'history'`, [orgId]);
  for (const h of history) {
    const rows = await db.query<{ day: string; n: number }>(
      `select ${DAY('p.at')} as day, count(*)::int as n from ${PERSON} p join item_events e using (position)
        where p.role = $7 and p.type = $5 and p.at >= $4 and not exists (select 1 from jsonb_each_text($6::jsonb) w where data->>w.key is distinct from w.value) group by 1`,
      [...args, h.counted.event, JSON.stringify(h.counted.where ?? {}), h.counted.whose === 'by' ? 'by' : 'to'],
    );
    for (const r of rows) pointed.push({ day: r.day, part: h.slug, n: r.n });
  }
  const judged = await db.query<{ day: string; part: string; yes: number; n: number }>(
    `select ${DAY('asked_at')} as day, slug as part, count(*) filter (where yes)::int as yes, count(*)::int as n from point_reads where org_id = $1 and user_id = $2 and asked_at >= $4 group by 1, 2`,
    args,
  );
  const out: DayCount[] = [];
  for (const p of pointed) out.push({ day: p.day, measure: MEASURE.point, part: p.part, n: p.n });
  for (const j of judged) out.push({ day: j.day, measure: MEASURE.point, part: j.part, n: j.yes }, { day: j.day, measure: MEASURE.pointOf, part: j.part, n: j.n });
  for (const t of turns) {
    out.push({ day: t.day, measure: MEASURE.typed, part: '', n: t.typed });
    if (t.told) out.push({ day: t.day, measure: MEASURE.told, part: '', n: t.told }, { day: t.day, measure: MEASURE.asked, part: 'chat', n: t.asked });
  }
  const steps = new Map<string, number>();
  for (const a of asked) {
    out.push({ day: a.day, measure: MEASURE.itemAsked, part: a.part, n: a.n });
    if (a.kind) steps.set(`${a.day}\n${a.kind}`, (steps.get(`${a.day}\n${a.kind}`) ?? 0) + a.n);
  }
  for (const [k, n] of steps) {
    const [day, kind] = k.split('\n') as [string, string];
    out.push({ day, measure: MEASURE.step, part: kind, n });
  }
  for (const e of stepsEnded) out.push({ day: e.day, measure: MEASURE.stepEnded, part: e.part, n: e.n });
  for (const e of stepsSeen) out.push({ day: e.day, measure: MEASURE.stepSeen, part: e.part, n: e.n });
  for (const f of filed) out.push({ day: f.day, measure: MEASURE.filed, part: f.part, n: f.n }, { day: f.day, measure: MEASURE.sameDay, part: f.part, n: f.same });
  for (const c of changed) out.push({ day: c.day, measure: MEASURE.changed, part: '', n: c.made }, { day: c.day, measure: MEASURE.changeNamed, part: '', n: c.named });
  for (const e of ended) out.push({ day: e.day, measure: MEASURE.run, part: e.part, n: e.n });
  for (const r of restarted) out.push({ day: r.day, measure: MEASURE.run, part: 'restarted', n: r.n });
  for (const s of sentBack) out.push({ day: s.day, measure: MEASURE.run, part: 'sent-back', n: s.n });
  for (const a of answered) out.push({ day: a.day, measure: MEASURE.answered, part: '', n: a.n });
  for (const c of corrected) out.push({ day: c.day, measure: MEASURE.corrected, part: '', n: c.n });
  for (const w of lateWaits) out.push({ day: w.day, measure: MEASURE.lateWait, part: '', n: w.n });
  // Asked items by part come from one group that splits steps by kind, so their parts are summed again here.
  return merge(out);
}

/** One count for each day, measure, and part. */
function merge(rows: readonly DayCount[]): DayCount[] {
  const by = new Map<string, DayCount>();
  for (const r of rows) {
    const k = `${r.day}\n${r.measure}\n${r.part}`;
    const was = by.get(k);
    by.set(k, was ? { ...r, n: was.n + r.n } : r);
  }
  return [...by.values()];
}

/** Keeps a person's history counts from the day `from` falls in: those days' rows, every measure but the cards, are replaced, and marked with the stamp of what was counted. */
export async function keepHistory(db: Db, orgId: string, userId: string, from: Date, stamp?: string): Promise<number> {
  const zone = await zoneOf(db, userId);
  const day = clockIn(zone, from).day;
  const start = await db.query<{ at: Date }>(`select ($1::date::timestamp at time zone $2) as at`, [day, zone]);
  const counts = await historyCounts(db, orgId, userId, zone, start[0]!.at);
  await db.transaction(async (tx) => {
    await tx.query('delete from person_days where org_id = $1 and user_id = $2 and day >= $3 and measure <> $4', [orgId, userId, day, CARD]);
    await tx.query('insert into person_days (org_id, user_id, day, measure, part, n) values ($1, $2, $3, $4, $5, 1)', [orgId, userId, day, KEPT, stamp ?? (await stampOf(tx, orgId))]);
    if (!counts.length) return;
    await tx.query(
      `insert into person_days (org_id, user_id, day, measure, part, n)
       select $1, $2, d::date, m, p, n from unnest($3::text[], $4::text[], $5::text[], $6::int[]) as c(d, m, p, n)`,
      [orgId, userId, counts.map((c) => c.day), counts.map((c) => c.measure), counts.map((c) => c.part), counts.map((c) => c.n)],
    );
  });
  return counts.length;
}

/**
 * One pass over the people the score is for: those who read their Inbox
 * or started a turn in the days kept. Each is kept from yesterday on; one
 * the score has never met, or whose days were kept before what is counted
 * changed, is kept from the first day it keeps.
 */
export async function scorePass(db: Db, log?: Logger, now = Date.now()): Promise<number> {
  const people = await db.query<{ org_id: string; user_id: string; kept: string | null }>(
    `select u.org_id, u.user_id, (select d.part from person_days d where d.org_id = u.org_id and d.user_id = u.user_id and d.measure = $2 order by d.day desc limit 1) as kept
       from (select org_id, user_id from desk_rows union select org_id, user_id from journal_turns where started_at > now() - make_interval(days => $1)) u`,
    [KEPT_DAYS, KEPT],
  );
  const stamps = new Map<string, string>();
  for (const p of people) {
    try {
      const stamp = stamps.get(p.org_id) ?? (await stampOf(db, p.org_id));
      stamps.set(p.org_id, stamp);
      await keepHistory(db, p.org_id, p.user_id, new Date(now - (p.kept === stamp ? 1 : KEPT_DAYS) * 86_400_000), stamp);
    } catch (err) {
      log?.warn('friction.keep.failed', { userId: p.user_id, error: err as Error });
    }
  }
  await db.query('delete from person_days where day < (now() - make_interval(days => $1))::date', [KEPT_DAYS + 1]);
  await db.query('delete from card_lives where gone_at < now() - make_interval(days => $1)', [KEPT_DAYS + 1]);
  return people.length;
}
