/**
 * What the pages of the Sprout section read: the day's counts the watch
 * keeps (sprout/watch/fold.ts), who used Sprout on which day, and the words
 * for an app, an act, and a time. Every number here was counted when it
 * happened; no page reads an answer, and none can name who used it how much.
 */
import type { Db } from '../../db/db.ts';
import { dayOf } from '../../day.ts';
import { begun, peopleByWave } from '../../sprout/rollout.ts';
import type { SproutConfig } from '../../sprout/settings.ts';
import { HUB_APP, WEB_APP } from '../../sprout/watch/act-name.ts';
import { quantile } from '../../sprout/watch/buckets.ts';
import type { What } from '../../sprout/watch/fold.ts';
import type { FailKind, DeadWhy } from '../../sprout/watch/fail-kind.ts';
import { agentTemplates } from '../../templates/store.ts';

const DAY_MS = 86_400_000;
/** The fewest people a number may stand for before it says so little that it would name one. */
export const FEW = 5;

/** A day some days from another. */
export const dayFrom = (day: string, by: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + by * DAY_MS).toISOString().slice(0, 10);

/** Days from one through another. */
export interface Span {
  readonly from: string;
  readonly to: string;
}
/** The last days through today, or the same count of days before them. */
export const lastDays = (n: number, back = 0, today = dayOf()): Span => ({ from: dayFrom(today, -(n * (back + 1)) + 1), to: dayFrom(today, -n * back) });
export const daysIn = (s: Span): string[] => Array.from({ length: Math.round((Date.parse(s.to) - Date.parse(s.from)) / DAY_MS) + 1 }, (_, i) => dayFrom(s.from, i));

export interface Tally {
  readonly key: string;
  readonly n: number;
  readonly total: number;
}

/** A span's counts, added up by what was counted and its key. */
export class Counts {
  readonly #by = new Map<string, Tally[]>();
  constructor(rows: readonly (Tally & { readonly what: string })[]) {
    for (const { what, ...t } of rows) this.#by.set(what, [...(this.#by.get(what) ?? []), t]);
  }
  /** Every key of a family, the most first. */
  all(what: What): readonly Tally[] {
    return this.#by.get(what) ?? [];
  }
  n(what: What, key?: string): number {
    return this.all(what).reduce((s, t) => s + (key === undefined || t.key === key ? t.n : 0), 0);
  }
  total(what: What, key?: string): number {
    return this.all(what).reduce((s, t) => s + (key === undefined || t.key === key ? t.total : 0), 0);
  }
  /** The time a share of the counted ones came in under; `under` picks one family of keys within the count. */
  time(what: What, share = 0.5, under = ''): number | undefined {
    return quantile(new Map(this.all(what).filter((t) => t.key.startsWith(under)).map((t) => [Number(t.key.slice(under.length)), t.n])), share);
  }
  /** Tool calls and how many failed, a job's among them where asked for. */
  calls(jobs = true): { readonly n: number; readonly fails: number } {
    return { n: this.n('act') + (jobs ? this.n('job-act') : 0), fails: this.total('act') + (jobs ? this.total('job-act') : 0) };
  }
  /** Each act's calls and fails, chats and jobs together. */
  acts(): readonly Tally[] {
    const by = new Map<string, { n: number; total: number }>();
    for (const t of [...this.all('act'), ...this.all('job-act')]) {
      const c = by.get(t.key) ?? { n: 0, total: 0 };
      by.set(t.key, { n: c.n + t.n, total: c.total + t.total });
    }
    return [...by].map(([key, c]) => ({ key, ...c })).sort((a, b) => b.total - a.total);
  }
  answers(): number {
    return this.n('turn');
  }
  /** The share of answers that finished; undefined with none. */
  finished(): number | undefined {
    const all = this.answers();
    return all ? 1 - this.n('dead') / all : undefined;
  }
}

export async function countsIn(db: Db, orgId: string, s: Span): Promise<Counts> {
  return new Counts(
    await db.query<Tally & { what: string }>('select what, key, sum(n)::int as n, sum(total)::float8 as total from sprout_day_counts where org_id = $1 and day between $2::date and $3::date group by what, key order by sum(n) desc, key', [orgId, s.from, s.to]),
  );
}

/** One person as the counts need them: no name, and never shown alone. */
export interface PersonUse {
  readonly id: string;
  readonly wave: string;
  readonly teams: readonly string[];
  /** They have Sprout: their wave has begun. */
  readonly has: boolean;
  readonly signed: boolean;
  readonly first: string | null;
  readonly last: string | null;
  /** Days they used it in the last seven. */
  readonly days: number;
  /** Dollars and answers in the calendar month. */
  readonly usd: number;
}

/** What some days' answers cost for each person who asked for one in them, somebody who left since among them; undefined with nobody. */
export function costEach(counts: Counts, used: ReadonlySet<string>): { readonly people: number; readonly usd: number | undefined } {
  return { people: used.size, usd: used.size ? counts.total('turn') / used.size : undefined };
}

/** How many of the people who have Sprout used it, so the number is always a part of the people it stands beside. */
export const usedOf = (folk: readonly PersonUse[], used: ReadonlySet<string>): number => folk.filter((u) => u.has && used.has(u.id)).length;

export async function peopleUse(db: Db, orgId: string, s: Pick<SproutConfig, 'waves' | 'rest'>, today = dayOf()): Promise<PersonUse[]> {
  const [rows, waves] = await Promise.all([
    db.query<{ id: string; signed: boolean; teams: string[]; first: string | null; last: string | null; days: number; usd: number }>(
      `select u.id, u.pending_since is null as signed, coalesce((select array_agg(m.team_id) from team_members m where m.user_id = u.id), '{}') as teams,
              to_char(d.first, 'YYYY-MM-DD') as first, to_char(d.last, 'YYYY-MM-DD') as last, coalesce(d.days, 0)::int as days, coalesce(d.usd, 0)::float8 as usd
         from users u left join (select user_id, min(day) as first, max(day) as last, count(*) filter (where day > $2::date - 7) as days, sum(usd) filter (where day >= date_trunc('month', $2::date)) as usd
           from sprout_person_days where org_id = $1 and day <= $2::date group by user_id) d on d.user_id = u.id
        where u.org_id = $1 and u.disabled_at is null and not u.outside`,
      [orgId, today],
    ),
    peopleByWave(db, orgId, s),
  ]);
  const start = new Map(s.waves.map((w) => [w.name, begun(w.starts, today)]));
  const rest = s.rest === 'now' || (s.rest !== 'never' && begun(s.rest, today));
  return rows.map((r) => {
    const wave = waves.get(r.id) ?? '';
    return { ...r, wave, has: wave ? (start.get(wave) ?? false) : rest };
  });
}

/** The people who used Sprout in each stretch of days, oldest first. */
export async function usedIn(db: Db, orgId: string, spans: readonly Span[]): Promise<readonly ReadonlySet<string>[]> {
  const rows = await db.query<{ i: number; id: string }>(
    `select s.i::int as i, d.user_id as id from jsonb_to_recordset($2::jsonb) as s(i int, f text, t text) join sprout_person_days d on d.org_id = $1 and d.day between s.f::date and s.t::date group by 1, 2`,
    [orgId, JSON.stringify(spans.map((s, i) => ({ i, f: s.from, t: s.to })))],
  );
  const out = spans.map(() => new Set<string>());
  for (const r of rows) out[r.i]!.add(r.id);
  return out;
}

/** The app of each template, by the name people know it. */
export async function appTitles(db: Db, orgId: string): Promise<(app: string) => string> {
  const by = new Map((await agentTemplates(db, orgId)).map((t) => [t.name, titleOf(t)]));
  return (app) => (app === HUB_APP ? 'Vantage' : app === WEB_APP ? 'The web' : (by.get(app) ?? sentence(app)));
}

/** A template with no title of its own is called by its id, and an id is read as words. */
const titleOf = (t: { readonly name: string; readonly title: string }): string => (t.title.toLowerCase() === t.name.toLowerCase() || ID.test(t.title) ? sentence(t.title) : capital(t.title.replace(/ tools$/i, '')));
const ID = /^[a-z0-9]+([-_][a-z0-9]+)+$/;

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const sentence = (s: string): string => capital(s.replace(/[_-]+/g, ' ').trim());

const VERB: Readonly<Record<string, string>> = { GET: 'read', POST: 'add', PUT: 'change', PATCH: 'change', DELETE: 'delete' };
/** Words that say an act by themselves: a path that ends in one needs no verb before it. */
const VERBS = new Set(['add', 'answer', 'ask', 'call', 'cancel', 'change', 'check', 'create', 'delete', 'explain', 'export', 'find', 'forward', 'get', 'import', 'list', 'move', 'open', 'outline', 'patch', 'publish', 'query', 'read', 'render', 'reply', 'run', 'save', 'search', 'send', 'start', 'stop', 'sync', 'update', 'upload', 'validate', 'write']);
/** What an act is in plain words: `GET /v1/users/{}/messages` is "read messages", and `POST /users/{}/sendMail` is "send mail". */
export function actWords(act: string): string {
  const m = /^([A-Z]+) (\/.*)$/.exec(act);
  if (m) {
    const last = m[2]!.split('/').filter((x) => x && x !== '{}' && !/^v\d/.test(x)).at(-1);
    const said = last ? sentence(last.replace(/([a-z])([A-Z])/g, '$1 $2')).toLowerCase() : 'something';
    return VERBS.has(said.split(' ')[0]!) ? said : `${VERB[m[1]!] ?? m[1]!.toLowerCase()} ${said}`;
  }
  if (act === 'vantage_tool') return 'tool call';
  return sentence(act.replace(/^vantage_/, '').replace(/[.]/g, ' ')).toLowerCase();
}

export const FAIL_WORDS: Readonly<Record<FailKind, string>> = {
  refused: 'App refused the request',
  slow: 'Too slow',
  signin: 'Sign-in ran out',
  denied: 'Not allowed',
  down: 'App was down',
  missing: 'Nothing was there',
  other: 'Something else',
};
export const DEAD_WORDS: Readonly<Record<DeadWhy, string>> = { limit: 'At a spending limit', machine: 'Its machine stopped', model: 'The model stopped', signin: 'A sign-in ran out', other: 'Something else' };

/** Where an answer was asked for, in the order the page draws them. */
export const FROM_WORDS: readonly (readonly [string, string])[] = [['page', 'On a page'], ['full', 'Full view'], ['card', 'Inbox card'], ['comment', 'Comment']];

/** A share as people read it: 97.2%, 0.4%, 12%. */
export function share(part: number, whole: number): string {
  if (!whole) return '0%';
  const pct = (part / whole) * 100;
  return `${pct >= 10 && pct < 90 ? Math.round(pct) : Math.round(pct * 10) / 10}%`;
}
/** A time in seconds: 4.1 s, 42 s, 3 min. */
export const seconds = (ms: number): string => (ms < 9950 ? `${(ms / 1000).toFixed(1).replace('.0', '')} s` : ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
export const count = (n: number): string => n.toLocaleString('en-US');
/** How many people, never a number so small that it points at somebody. */
export const people = (n: number): string => (n > 0 && n < FEW ? `Under ${FEW}` : count(n));
/** A number beside what it was: up, down, or the same. */
export const versus = (now: string, was: string, up: boolean | undefined): string => (now === was || up === undefined ? 'No change' : `${up ? 'Up' : 'Down'} from ${was}`);
/** Dollars on these pages: whole ones past ten, cents under. */
export const dollars = (n: number): string => (n >= 100 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(2)}`);

/** Two weeks without it, after using it, is quiet. */
const QUIET_DAYS = 14;
export const quietOnes = (folk: readonly PersonUse[], today = dayOf()): readonly PersonUse[] => folk.filter((u) => u.has && u.signed && u.last !== null && u.last < dayFrom(today, -QUIET_DAYS + 1));

/** A model by the name people know it: claude-opus-5 is Opus. */
export function modelWord(model: string): string {
  const word = /(opus|sonnet|haiku|fable)/i.exec(model)?.[1] ?? model;
  return word.charAt(0).toUpperCase() + word.slice(1);
}
