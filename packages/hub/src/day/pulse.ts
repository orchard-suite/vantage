/**
 * How busy a person's agents are, minute by minute (VANW-1378). Each tool
 * call, prompt, and reply is one event, counted with no payload: a
 * session's hooks send theirs a second at a time, and the hub counts the
 * Sprout conversations it runs itself or on the shared host as they write.
 * The counts are kept per minute and per run or conversation, so Today
 * draws the day on open. The person's open pages hear at most once a
 * second, not once an event: the teller gathers each person's changed
 * minutes and says them once on their own stream.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { channelName } from '../db/db.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { runHref } from '../floor/words.ts';
import { SPROUT_PAGE, type EventBody } from '../sprout/contract.ts';
import { minuteOf, type DayPulse, type PulseBin, type PulseSource } from './pulse-model.ts';

/** What made the events: a session's run, or a Sprout conversation. */
export type PulseFrom = { readonly run: string } | { readonly conversation: string };

/** How long the teller gathers a person's minutes before it says them. */
export const TELL_MS = 1_000;
/** The most a notice may carry; past it the sources go and the counts alone are said. */
const NOTICE_MAX = 7_800;
/** A source's name, cut to this. */
const TITLE_MAX = 120;

const sourceKey = (f: PulseFrom): string => ('run' in f ? `run:${f.run}` : `conversation:${f.conversation}`);

/** The kinds of a Sprout conversation's events that count, as a session's hooks count theirs: each turn a message starts, each tool call, and each reply's end. */
export function sproutEvents(bodies: readonly EventBody[]): number {
  return bodies.filter((b) => b.kind === 'turn.started' || b.kind === 'tool.started' || b.kind === 'turn.ended').length;
}

/** Adds events to the minutes they fell in. `counts` maps a minute since the epoch to its events. */
export async function keepPulse(db: Db, who: { readonly orgId: string; readonly userId: string }, from: PulseFrom, counts: ReadonlyMap<number, number>): Promise<void> {
  const minutes = [...counts.keys()];
  if (!minutes.length) return;
  await db.query(
    `insert into agent_pulse (org_id, user_id, minute, source, events)
     select $1, $2, to_timestamp(m * 60), $3, n from unnest($4::bigint[], $5::int[]) as t(m, n)
     on conflict (user_id, minute, source) do update set events = agent_pulse.events + excluded.events`,
    [who.orgId, who.userId, sourceKey(from), minutes, minutes.map((m) => counts.get(m)!)],
  );
}

/** The person's pulse over a window, or only the minutes named; none when their agents made nothing in it. */
export async function readPulse(db: Db, userId: string, w: { readonly start: Date; readonly end: Date } | { readonly minutes: readonly number[] }): Promise<DayPulse | undefined> {
  const rows = await db.query<{ m: string | number; source: string; events: number; org_id: string }>(
    'minutes' in w
      ? 'select (extract(epoch from minute) / 60)::bigint as m, source, events, org_id from agent_pulse where user_id = $1 and minute = any(select to_timestamp(x * 60) from unnest($2::bigint[]) as x) order by minute, source'
      : 'select (extract(epoch from minute) / 60)::bigint as m, source, events, org_id from agent_pulse where user_id = $1 and minute >= $2 and minute < $3 order by minute, source',
    'minutes' in w ? [userId, w.minutes] : [userId, w.start, w.end],
  );
  if (!rows.length) return undefined;
  const ids = [...new Set(rows.map((r) => r.source))];
  const sources = await namesOf(db, rows[0]!.org_id, ids);
  const place = new Map(ids.map((id, i) => [id, i]));
  const bins = new Map<number, [number, number, number[], number[]]>();
  for (const r of rows) {
    const m = Number(r.m);
    const b = bins.get(m) ?? [m, 0, [], []];
    b[1] += r.events;
    b[2].push(place.get(r.source)!);
    b[3].push(r.events);
    bins.set(m, b);
  }
  return { bins: [...bins.values()], sources };
}

/** Each source as the lane's card names it: a run by its name or its agent's, a conversation by its title. */
async function namesOf(db: Db, orgId: string, ids: readonly string[]): Promise<PulseSource[]> {
  const runs = ids.filter((s) => s.startsWith('run:')).map((s) => s.slice(4));
  const talks = ids.filter((s) => s.startsWith('conversation:')).map((s) => s.slice(13));
  const [r, t] = await Promise.all([
    runs.length ? db.query<{ id: string; title: string | null }>('select r.id, coalesce(r.title, a.name) as title from runs r left join agents a on a.id = r.agent_id where r.org_id = $1 and r.id = any($2::text[])', [orgId, runs]) : [],
    talks.length ? db.query<{ id: string; title: string }>('select id, title from sprout_conversation_rows where org_id = $1 and id = any($2::text[])', [orgId, talks]) : [],
  ]);
  const named = new Map<string, string>([...r.map((x) => [`run:${x.id}`, x.title ?? ''] as const), ...t.map((x) => [`conversation:${x.id}`, x.title] as const)]);
  const cut = (s: string): string => (s.length > TITLE_MAX ? `${s.slice(0, TITLE_MAX - 1).trimEnd()}…` : s);
  return ids.map((id) => {
    const run = id.startsWith('run:');
    const own = id.slice(run ? 4 : 13);
    return { id, title: cut(named.get(id) || (run ? 'An agent run' : 'A Sprout conversation')), href: run ? runHref(own) : `${SPROUT_PAGE}/${encodeURIComponent(own)}` };
  });
}

/** Gathers the minutes that changed for each person and says them on their stream once a second. */
/** What a pulse needs of the hub: its database, its log, and the ledger that names the teller's pass. */
export type PulseCtx = Pick<AppContext, 'db' | 'log' | 'load'>;

export class PulseTeller {
  private readonly told = new Map<string, Set<number>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly ctx: PulseCtx) {}

  /** The person's minutes changed; their stream hears within a second. */
  touch(userId: string, minutes: Iterable<number>): void {
    const set = this.told.get(userId) ?? new Set<number>();
    for (const m of minutes) set.add(m);
    this.told.set(userId, set);
    if (this.timer) return;
    this.timer = setTimeout(() => void this.ctx.load.loop('pulse tell', () => this.flush()), TELL_MS);
    (this.timer as { unref?: () => void }).unref?.();
  }

  /** Says each person's changed minutes now, once each. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const due = [...this.told];
    this.told.clear();
    for (const [userId, minutes] of due) {
      try {
        const pulse = await readPulse(this.ctx.db, userId, { minutes: [...minutes] });
        if (!pulse) continue;
        const said = JSON.stringify({ pulse });
        // A notice has a size limit: past it the counts go alone, and the page reads the names with the day.
        const notice = said.length <= NOTICE_MAX ? said : JSON.stringify({ pulse: { bins: pulse.bins.map(([m, n]): PulseBin => [m, n, [], []]), sources: [] } });
        await this.ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, userId), notice);
      } catch (err) {
        this.ctx.log.warn('pulse.tell.failed', { userId, error: err });
      }
    }
  }
}

const tellers = new WeakMap<Db, PulseTeller>();

/** The hub's one teller for its database. */
export function pulseTeller(ctx: PulseCtx): PulseTeller {
  let t = tellers.get(ctx.db);
  if (!t) tellers.set(ctx.db, (t = new PulseTeller(ctx)));
  return t;
}

/** Counts events made now and tells the person's stream. `db` is the transaction to write in, when the caller holds one. */
export async function pulseNow(ctx: PulseCtx, who: { readonly orgId: string; readonly userId: string }, from: PulseFrom, events: number, db: Db = ctx.db, now = Date.now()): Promise<void> {
  if (events <= 0) return;
  const m = minuteOf(now);
  await keepPulse(db, who, from, new Map([[m, events]]));
  pulseTeller(ctx).touch(who.userId, [m]);
}

/** A Sprout conversation's write, with `also` and then the pulse its events make, in one transaction: the hub's own sessions run no hooks, so the hub counts their events as it keeps them. */
export const withPulse =
  (ctx: PulseCtx, row: { readonly org_id: string; readonly user_id: string }, conversation: string, bodies: readonly EventBody[], also?: (tx: Db) => Promise<void>) =>
  async (tx: Db): Promise<void> => {
    await also?.(tx);
    await pulseNow(ctx, { orgId: row.org_id, userId: row.user_id }, { conversation }, sproutEvents(bodies), tx);
  };
