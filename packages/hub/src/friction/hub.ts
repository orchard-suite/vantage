/**
 * The friction score of a whole hub, or of one team in it (VAN-3196): the
 * same rows each person's own score reads, summed, so the hub's page and
 * a person's draw one answer at two zooms (VAN-3081). It counts nothing:
 * the Inbox builder and the worker kept every row. Numbers by person are
 * read only for a reader who may see numbers about people (VAN-3094).
 */
import type { Db } from '../db/db.ts';
import { clockIn } from '../day.ts';
import { zoneOf } from '../jobs/fire.ts';
import { CARD, partOf, REAL, type Need } from './cards.ts';
import { MEASURE } from './days.ts';
import { kindLives } from './lives.ts';
import { daysOf, RATE_DAYS, releasesOf, SHOWN_DAYS, turnsOf, type Day, type KeptRow, type Score } from './read.ts';

/** One person's line: the cards that wait on them now, by group, and their questions in chat per 100 typed messages over the week. */
export interface PersonLine {
  readonly userId: string;
  readonly name: string;
  readonly teams: readonly string[];
  readonly real: number;
  readonly gate: number;
  readonly upkeep: number;
  readonly unsorted: number;
  /** Null until a turn of theirs says how many it asked. */
  readonly chatRate: number | null;
}

/** How long the cards of one group wait, in hours: the middle of those that ended in the days shown or still wait, and the oldest still waiting. */
export interface GroupWait {
  readonly wait: number | null;
  readonly oldest: number | null;
}

export type Group = 'real' | 'gate' | 'upkeep';

/** What a card's need is to the person: something they truly must do, a gate they hold, or upkeep that is not theirs. Unsorted is neither. */
export const groupOf = (need: Need): Group | null => (REAL.has(need) ? 'real' : need === 'gate' ? 'gate' : need === 'upkeep' ? 'upkeep' : null);

export interface HubScore extends Score {
  /** People with a count in the days shown. */
  readonly people: number;
  /** Each person, the most upkeep first; null for a reader who may not see numbers about people. */
  readonly persons: readonly PersonLine[] | null;
  readonly teams: readonly { readonly id: string; readonly name: string }[];
  /** The team the score is for; null for the whole hub. */
  readonly team: string | null;
  readonly waits: Readonly<Record<Group, GroupWait>>;
  /** The middle person's questions in chat per 100 typed messages, over the week; null with nobody counted. */
  readonly middleRate: number | null;
  /** The days the reader picked: the cards' lives and the chart cover these, the newest of `days`. */
  readonly window: number;
}

/** The stretches of days a reader may pick. */
export const WINDOWS = [7, 30, 90] as const;
/** The days read however few are picked, so a number has one from three weeks before to stand beside. */
const COMPARE_DAYS = 28;

interface CardRow extends KeptRow {
  readonly user_id: string;
}

/**
 * A day's cards for many people: each person's last kept build stands
 * until their next one, so a day their Inbox was not built reads as the
 * cards they still held, never as none.
 */
export function carried(rows: readonly CardRow[], days: readonly string[]): { readonly rows: KeptRow[]; readonly last: Map<string, readonly CardRow[]> } {
  const by = new Map<string, Map<string, CardRow[]>>();
  for (const r of rows) {
    const mine = by.get(r.user_id) ?? by.set(r.user_id, new Map()).get(r.user_id)!;
    (mine.get(r.day) ?? mine.set(r.day, []).get(r.day)!).push(r);
  }
  const out: KeptRow[] = [];
  const last = new Map<string, readonly CardRow[]>();
  for (const [user, mine] of by) {
    const kept = [...mine.keys()].sort();
    for (const day of days) {
      const from = kept.filter((k) => k <= day).at(-1);
      if (!from) continue;
      for (const r of mine.get(from)!) out.push({ day, measure: CARD, part: r.part, n: r.n });
      if (day === days.at(-1)) last.set(user, mine.get(from)!);
    }
  }
  return { rows: out, last };
}

const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

/** The days of many people's kept rows summed, from `first` through `today`: everyone's, or the users named. */
export async function hubDaysOf(db: Db, orgId: string, users: readonly string[] | null, first: string, today: string): Promise<{ readonly days: Day[]; readonly held: ReturnType<typeof carried> }> {
  // The cards are read from before the first day, so a person whose Inbox was last built then still counts.
  const cards = await db.query<CardRow>(
    `select user_id, to_char(day, 'YYYY-MM-DD') as day, measure, part, n from person_days
      where org_id = $1 and measure = $4 and part <> '' and day >= $3::date - 14 and ($2::text[] is null or user_id = any($2)) order by day`,
    [orgId, users, first, CARD],
  );
  const rest = await db.query<KeptRow>(
    `select to_char(day, 'YYYY-MM-DD') as day, measure, part, sum(n)::int as n from person_days
      where org_id = $1 and measure <> $4 and day >= $3::date and ($2::text[] is null or user_id = any($2)) group by 1, 2, 3`,
    [orgId, users, first, CARD],
  );
  // A watched number is the hub's, never a person's or a team's.
  const watched = users ? [] : await db.query<KeptRow>(`select to_char(day, 'YYYY-MM-DD') as day, m.measure, slug as part, m.n from watch_days cross join lateral (values ('${MEASURE.point}', n), ('${MEASURE.pointOf}', of)) m(measure, n) where org_id = $1 and day >= $2::date and m.n is not null`, [orgId, first]);
  const held = carried(cards, daysOf([], first, today).map((d) => d.day));
  return { days: daysOf([...held.rows, ...rest, ...watched], first, today), held };
}

/** The hub's score, or one team's, over the days shown, in the reader's time zone. */
export async function hubScoreOf(db: Db, orgId: string, reader: { readonly userId: string; readonly people: boolean }, opts: { readonly team?: string | undefined; readonly now?: Date; readonly window?: number } = {}): Promise<HubScore> {
  const now = opts.now ?? new Date();
  const window = opts.window ?? SHOWN_DAYS;
  const shown = Math.max(window, COMPARE_DAYS);
  const zone = await zoneOf(db, reader.userId);
  const today = clockIn(zone, now).day;
  const first = clockIn(zone, new Date(now.getTime() - (shown - 1) * 86_400_000)).day;
  const teams = await db.query<{ id: string; name: string }>('select id, name from teams where org_id = $1 order by name', [orgId]);
  const team = opts.team && teams.some((t) => t.id === opts.team) ? opts.team : null;
  const users = team ? (await db.query<{ user_id: string }>('select user_id from team_members where org_id = $1 and team_id = $2', [orgId, team])).map((r) => r.user_id) : null;
  const { days, held } = await hubDaysOf(db, orgId, users, first, today);
  const releases = await releasesOf(db, zone, first, { orgId });
  const from = new Date(now.getTime() - window * 86_400_000);
  const kinds = await kindLives(db, { orgId, ...(users ? { users } : {}) }, from, now);
  const waitRows = await db.query<{ need: Need; wait: number; open: boolean }>(
    `select need, (extract(epoch from (coalesce(gone_at, $4) - since)) / 3600)::float8 as wait, gone_at is null as open from card_lives
      where org_id = $1 and ($2::text[] is null or user_id = any($2)) and (gone_at is null or gone_at >= $3)`,
    [orgId, users, from, now],
  );
  const waits = Object.fromEntries(
    (['real', 'gate', 'upkeep'] as const).map((g) => {
      const mine = waitRows.filter((r) => groupOf(r.need) === g);
      const open = mine.filter((r) => r.open).map((r) => r.wait);
      return [g, { wait: median(mine.map((r) => r.wait)), oldest: open.length ? Math.max(...open) : null }];
    }),
  ) as Record<Group, GroupWait>;
  const week = clockIn(zone, new Date(now.getTime() - (RATE_DAYS - 1) * 86_400_000)).day;
  const rates = await db.query<{ user_id: string; asked: number; told: number }>(
    `select user_id, coalesce(sum(n) filter (where measure = $4), 0)::int as asked, coalesce(sum(n) filter (where measure = $5), 0)::int as told from person_days
      where org_id = $1 and measure in ($4, $5) and day >= $3::date and ($2::text[] is null or user_id = any($2)) group by 1`,
    [orgId, users, week, MEASURE.asked, MEASURE.told],
  );
  const rateOf = new Map(rates.filter((r) => r.told).map((r) => [r.user_id, (100 * r.asked) / r.told]));
  const counted = new Set([...held.last.keys(), ...rates.map((r) => r.user_id)]);
  let persons: PersonLine[] | null = null;
  if (reader.people && counted.size) {
    const who = await db.query<{ id: string; name: string; teams: string[] | null }>(
      `select u.id, coalesce(nullif(u.display_name, ''), u.email, u.subject) as name,
              (select array_agg(t.name order by t.name) from team_members m join teams t on t.id = m.team_id where m.user_id = u.id) as teams
         from users u where u.org_id = $1 and u.id = any($2::text[])`,
      [orgId, [...counted]],
    );
    persons = who
      .map((u) => {
        const c = { real: 0, gate: 0, upkeep: 0, unsorted: 0 };
        for (const r of held.last.get(u.id) ?? []) {
          const need = partOf(r.part).need;
          c[groupOf(need) ?? 'unsorted'] += Number(r.n);
        }
        return { userId: u.id, name: u.name, teams: u.teams ?? [], ...c, chatRate: rateOf.get(u.id) ?? null };
      })
      .sort((a, b) => b.upkeep - a.upkeep || b.gate - a.gate || a.name.localeCompare(b.name));
  }
  return { zone, today, days, releases, turned: turnsOf(days, releases, today), kinds, people: counted.size, persons, teams, team, waits, middleRate: median([...rateOf.values()]), window };
}
