/**
 * A person's friction score as one answer (VAN-3196): the rows the Inbox
 * builder and the worker kept, laid out by day, the hub's releases in that
 * stretch, and each number that turned the wrong way after a release. The
 * page and the text both draw this answer; neither counts.
 */
import type { Db } from '../db/db.ts';
import { zoneOf } from '../jobs/fire.ts';
import { clockIn } from '../day.ts';
import { CARD, partOf, REAL, type Need } from './cards.ts';
import { kindLives, type KindLife } from './lives.ts';
import { MEASURE } from './days.ts';

/** How many days the page and the text show. */
export const SHOWN_DAYS = 30;
/** The days on each side of a release's day that say whether a number turned. */
export const TURN_DAYS = 3;
/** How much worse the days after a release must be than the days before: more than a fifth. */
export const TURN_SHARE = 0.2;

/** One day's numbers; null where nothing counted it that day. */
export interface Day {
  readonly day: string;
  /** Cards waiting at the day's last Inbox build, by what they ask. */
  readonly cards: Readonly<Record<Need, number>> | null;
  readonly typed: number;
  /** Questions asked in chat, and how many typed messages said how many they asked. */
  readonly chat: { readonly asked: number; readonly told: number } | null;
  /** Questions asked on items, by what they ask: ruling, choice, yours, unsorted, person, hub. */
  readonly items: Readonly<Record<string, number>>;
  readonly steps: Readonly<Record<string, number>>;
  /** Steps that ended, by how: found (the hub saw it done), did, cannot, withdrawn. */
  readonly stepsEnded: Readonly<Record<string, number>>;
  /** Steps seen done with nobody's word, by `sight/woke`: the sight that saw it (hub, catalog, connector, agent) and what woke the look. */
  readonly stepsSeen: Readonly<Record<string, number>>;
  readonly filed: number;
  readonly sameDay: number;
  /** Commits their sessions made that are work of their own, and how many of them name an item or a feature. */
  readonly changes: { readonly made: number; readonly named: number };
  readonly runs: { readonly finished: number; readonly stopped: number; readonly restarted: number; readonly sentBack: number };
  /** Every kept count of the day as `measure|part`, so a friction point reads any of them. */
  readonly raw: Readonly<Record<string, number>>;
}

/** A mark on the charts: a release the hub ran, on the day its first process started, or a change to the rules agents load, on the day it was saved, in the reader's zone. */
export interface Release {
  /** The release, or the rules that changed and their version. */
  readonly version: string;
  readonly at: string;
  readonly day: string;
  /** A release of the hub, or a change to the rules agents load; a release when absent. */
  readonly kind?: 'release' | 'rules';
}

/** A number that turned the wrong way after a day's releases. */
export interface Turned {
  readonly metric: Metric;
  readonly day: string;
  readonly versions: readonly string[];
  readonly before: number;
  readonly after: number;
}

/** The daily numbers a release can turn the wrong way, and which way is better for each. */
export const METRICS = {
  upkeep: { words: 'Cards that are not yours to do', better: 'lower' },
  gate: { words: 'Cards that wait for your own move', better: 'lower' },
  chatRate: { words: 'Questions in chat per 100 messages you typed', better: 'lower' },
  itemRate: { words: 'Questions agents asked on items per 100 messages you typed', better: 'lower' },
  steps: { words: 'Steps asked of you', better: 'lower' },
  named: { words: 'Share of changes that name an item or a feature', better: 'higher' },
  stopped: { words: "Agents' work stopped before it finished", better: 'lower' },
  restarted: { words: "Agents' work started again", better: 'lower' },
  sentBack: { words: "Agents' work sent back", better: 'lower' },
} as const satisfies Record<string, { words: string; better: 'lower' | 'higher' }>;
export type Metric = keyof typeof METRICS;

/** One day's value of each metric; null where the day has none. */
export function metricOf(m: Metric, d: Day): number | null {
  switch (m) {
    case 'upkeep':
      return d.cards ? d.cards.upkeep : null;
    case 'gate':
      return d.cards ? d.cards.gate : null;
    case 'chatRate':
      return d.chat && d.chat.told ? (100 * d.chat.asked) / d.chat.told : null;
    case 'itemRate':
      return d.typed ? (100 * agentAsked(d.items)) / d.typed : null;
    case 'steps':
      return Object.values(d.steps).reduce((s, n) => s + n, 0);
    case 'named':
      return d.changes.made ? d.changes.named / d.changes.made : null;
    case 'stopped':
      return d.runs.stopped;
    case 'restarted':
      return d.runs.restarted;
    case 'sentBack':
      return d.runs.sentBack;
  }
}

/** The parts of questions on items an agent asked: what it named, or unsorted. A person's own question and one the hub asks itself are not an agent's. */
const AGENT_PARTS: ReadonlySet<string> = new Set(['ruling', 'choice', 'yours', 'yes', 'unsorted']);

/** Questions on items agents asked. */
export const agentAsked = (items: Readonly<Record<string, number>>): number => Object.entries(items).reduce((s, [k, n]) => (AGENT_PARTS.has(k) ? s + n : s), 0);

/** The person's score: each day shown, oldest first, and the releases in it. */
export interface Score {
  readonly zone: string;
  readonly today: string;
  readonly days: readonly Day[];
  readonly releases: readonly Release[];
  readonly turned: readonly Turned[];
  /** Each kind of card over the days shown: how many wait now, how those that ended did, and how long they waited. */
  readonly kinds: readonly KindLife[];
}

const mean = (xs: readonly (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};

/** The smallest move that counts as a turn: one whole thing, or five points of a share. */
const floorOf = (m: Metric): number => (m === 'named' ? 0.05 : 1);

/**
 * Each metric that turned the wrong way after a day with releases: the
 * days after it, up to three and none of them today, against the three
 * before it, worse by more than a fifth and by more than the metric's
 * smallest move.
 */
export function turnsOf(days: readonly Day[], releases: readonly Release[], today: string): Turned[] {
  const out: Turned[] = [];
  const index = new Map(days.map((d, i) => [d.day, i]));
  const releaseDays = [...new Set(releases.map((r) => r.day))];
  for (const day of releaseDays) {
    const i = index.get(day);
    if (i === undefined) continue;
    const before = days.slice(Math.max(0, i - TURN_DAYS), i);
    const after = days.slice(i + 1, i + 1 + TURN_DAYS).filter((d) => d.day !== today);
    if (!before.length || !after.length) continue;
    for (const m of Object.keys(METRICS) as Metric[]) {
      const b = mean(before.map((d) => metricOf(m, d)));
      const a = mean(after.map((d) => metricOf(m, d)));
      if (b === null || a === null) continue;
      const worse = METRICS[m].better === 'lower' ? a - b : b - a;
      if (worse > floorOf(m) && worse > Math.abs(b) * TURN_SHARE) out.push({ metric: m, day, versions: releases.filter((r) => r.day === day).map((r) => r.version), before: b, after: a });
    }
  }
  return out;
}

const NO_CARDS: Record<Need, number> = { ruling: 0, choice: 0, step: 0, person: 0, unsorted: 0, gate: 0, upkeep: 0 };

/** The days from `first` through `last`, as `YYYY-MM-DD`. */
function daysFrom(first: string, last: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${first}T12:00:00Z`); t <= Date.parse(`${last}T12:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** One kept count as a read hands it over. */
export interface KeptRow {
  readonly day: string;
  readonly measure: string;
  readonly part: string;
  readonly n: number;
}

/** The kept rows laid out by day, from `first` through `today`: one person's, or many people's summed. */
export function daysOf(rows: readonly KeptRow[], first: string, today: string): Day[] {
  const by = new Map<string, KeptRow[]>();
  for (const r of rows) (by.get(r.day) ?? by.set(r.day, []).get(r.day)!).push(r);
  return daysFrom(first, today).map((day): Day => {
    const rs = by.get(day) ?? [];
    const sum = (measure: string, part?: string): number => rs.filter((r) => r.measure === measure && (part === undefined || r.part === part)).reduce((s, r) => s + Number(r.n), 0);
    const parts = (measure: string): Record<string, number> => {
      const out: Record<string, number> = {};
      for (const r of rs) if (r.measure === measure) out[r.part] = (out[r.part] ?? 0) + Number(r.n);
      return out;
    };
    const cardRows = rs.filter((r) => r.measure === CARD);
    const cards = cardRows.length ? { ...NO_CARDS } : null;
    for (const r of cardRows) if (r.part && cards) cards[partOf(r.part).need] += Number(r.n);
    const told = sum(MEASURE.told);
    return {
      day,
      cards,
      typed: sum(MEASURE.typed),
      chat: told ? { asked: sum(MEASURE.asked), told } : null,
      items: parts(MEASURE.itemAsked),
      steps: parts(MEASURE.step),
      stepsEnded: parts(MEASURE.stepEnded),
      stepsSeen: parts(MEASURE.stepSeen),
      filed: sum(MEASURE.filed),
      sameDay: sum(MEASURE.sameDay),
      changes: { made: sum(MEASURE.changed), named: sum(MEASURE.changeNamed) },
      runs: { finished: sum(MEASURE.run, 'finished'), stopped: sum(MEASURE.run, 'stopped'), restarted: sum(MEASURE.run, 'restarted'), sentBack: sum(MEASURE.run, 'sent-back') },
      raw: Object.fromEntries(rs.filter((r) => r.measure !== CARD).reduce((m, r) => m.set(`${r.measure}|${r.part}`, (m.get(`${r.measure}|${r.part}`) ?? 0) + Number(r.n)), new Map<string, number>())),
    };
  });
}

/** The hub's releases from `first` on, on the day each first ran, and each change to the rules agents load on this hub, in a zone. */
export async function releasesOf(db: Db, zone: string, first: string, rules?: { readonly orgId: string; readonly userId?: string }): Promise<Release[]> {
  const rel = await db.query<{ version: string; at: Date }>(`select version, at from hub_releases where at >= $1::date - 1 order by at`, [first]);
  const marks: Release[] = rel.map((r) => ({ version: r.version, at: new Date(r.at).toISOString(), day: clockIn(zone, new Date(r.at)).day, kind: 'release' }));
  if (rules) marks.push(...(await rulesOf(db, rules.orgId, first, rules.userId)).map((r) => ({ ...r, day: clockIn(zone, new Date(r.at)).day, kind: 'rules' as const })));
  return marks.filter((r) => r.day >= first).sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Each saved change to the rules agents load from this hub: a layer of
 * instructions (the estate's, a domain's, a persona's, a space's), and,
 * for one person's own score, their own instructions and facts. Every
 * version is kept where it is saved, so nothing is copied here.
 */
async function rulesOf(db: Db, orgId: string, first: string, userId?: string): Promise<{ version: string; at: string }[]> {
  const layers = await db.query<{ name: string; version: number; at: Date }>(
    `select case when l.domain is not null then 'the ' || l.domain || ' domain''s rules' when l.persona is not null then 'the ' || l.persona || ' persona''s rules'
                 when l.workspace_id is not null then coalesce(w.name, w.slug) || '''s rules' else 'the estate''s rules' end as name, l.version, l.created_at as at
       from sprout_layers l left join workspaces w on w.id = l.workspace_id where l.org_id = $1 and l.created_at >= $2::date - 1 order by l.created_at`,
    [orgId, first],
  );
  const own = userId
    ? await db.query<{ name: string; version: number; at: Date }>(
        `select case when name = 'person.facts' then 'your facts' when name = 'sprout.cards' then 'your Sprout cards' else 'your instructions' end as name, version, created_at as at from person_pref_versions where user_id = $1 and created_at >= $2::date - 1 order by created_at`,
        [userId, first],
      )
    : [];
  return [...layers, ...own].map((r) => ({ version: `${r.name}, version ${r.version}`, at: new Date(r.at).toISOString() }));
}

/** The person's score over the days shown, read from the rows kept. */
export async function scoreOf(db: Db, orgId: string, userId: string, now = new Date(), shown = SHOWN_DAYS): Promise<Score> {
  const zone = await zoneOf(db, userId);
  const today = clockIn(zone, now).day;
  const first = clockIn(zone, new Date(now.getTime() - (shown - 1) * 86_400_000)).day;
  const rows = await db.query<KeptRow>(
    `select to_char(day, 'YYYY-MM-DD') as day, measure, part, n from person_days where org_id = $1 and user_id = $2 and day >= $3::date order by day`,
    [orgId, userId, first],
  );
  const days = daysOf(rows, first, today);
  const releases = await releasesOf(db, zone, first, { orgId, userId });
  const kinds = await kindLives(db, { orgId, users: [userId] }, new Date(now.getTime() - shown * 86_400_000), now);
  return { zone, today, days, releases, turned: turnsOf(days, releases, today), kinds };
}

/** How many of today's cards truly wait on the person, how many wait at a gate for their own move, how many are upkeep that is not theirs to do, and how many are unsorted. */
export function cardsNow(s: Pick<Score, 'days'>): { readonly real: number; readonly gate: number; readonly upkeep: number; readonly unsorted: number } | null {
  const c = s.days.at(-1)?.cards;
  if (!c) return null;
  return { real: realOf(c), gate: c.gate, upkeep: c.upkeep, unsorted: c.unsorted };
}

/** A day's cards that truly wait on a person. */
export const realOf = (c: Readonly<Record<Need, number>>): number => (Object.keys(c) as Need[]).filter((k) => REAL.has(k)).reduce((n, k) => n + c[k], 0);

/** The days a rate at the top of the page sums. */
export const RATE_DAYS = 7;

/** The numbers the top of the page and the text open with: today's cards, then rates and counts over the last week, today counted. */
export interface Headline {
  readonly cards: ReturnType<typeof cardsNow>;
  readonly typed: number;
  /** Questions in chat per 100 typed messages that said; null until a turn says. */
  readonly chatRate: number | null;
  readonly told: number;
  /** Questions on items an agent or the hub asked, per 100 typed messages; null with none typed. */
  readonly itemRate: number | null;
  readonly itemAsked: number;
  readonly steps: number;
  readonly filedToday: number;
  readonly filed: number;
  readonly sameDay: number;
  readonly changes: Day['changes'];
  readonly runs: Day['runs'];
}

export function headlineOf(s: Pick<Score, 'days'>, days = RATE_DAYS): Headline {
  const week = s.days.slice(-days);
  const sum = (f: (d: Day) => number): number => week.reduce((n, d) => n + f(d), 0);
  const typed = sum((d) => d.typed);
  const told = sum((d) => d.chat?.told ?? 0);
  const itemAsked = sum((d) => agentAsked(d.items));
  return {
    cards: cardsNow(s),
    typed,
    chatRate: told ? (100 * sum((d) => d.chat?.asked ?? 0)) / told : null,
    told,
    itemRate: typed ? (100 * itemAsked) / typed : null,
    itemAsked,
    steps: sum((d) => Object.values(d.steps).reduce((a, b) => a + b, 0)),
    filedToday: s.days.at(-1)?.filed ?? 0,
    filed: sum((d) => d.filed),
    sameDay: sum((d) => d.sameDay),
    changes: { made: sum((d) => d.changes.made), named: sum((d) => d.changes.named) },
    runs: { finished: sum((d) => d.runs.finished), stopped: sum((d) => d.runs.stopped), restarted: sum((d) => d.runs.restarted), sentBack: sum((d) => d.runs.sentBack) },
  };
}
