/**
 * The whole hub's pulse, told to every open page (VAN-5067 point 4): how
 * busy every agent was in the last hour, how many builders and chats are at
 * work, and how many people are here. It costs the same however many pages
 * are open. Each process says once a beat who it holds streams for; one of
 * them, whichever comes first, does the count for all, and one notice hands
 * it to every process, which hands it to its streams. Nothing is counted
 * while nobody looks.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { channelName, maybe } from '../db/db.ts';
import { createLive, type Live } from '../live.ts';
import { minuteOf } from '../day/pulse-model.ts';
import { buildersAtWork } from '../tracking/fuse.ts';
import { BARS, BAR_MINUTES, FEW_PEOPLE, type HubPulseNow } from './model.ts';

/** What one process hands the others, read back whole or not at all. */
const HubPulseSchema: z.ZodType<HubPulseNow> = z.object({
  bars: z.array(z.number().int().nonnegative()).length(BARS),
  builders: z.number().int().nonnegative(),
  chats: z.number().int().nonnegative(),
  people: z.number().int().optional(),
});

export type HubPulseCtx = Pick<AppContext, 'db' | 'log' | 'load'>;

const HUB_CHANNEL_PREFIX = 'vantage_hub';
/** How often a process with an open page beats. */
export const BEAT_MS = 10_000;
/** A count this new is every process's; a little under a beat, so one beat in turn does it. */
const COUNT_SECONDS = 9;
/** A process that missed three beats holds nobody. */
const HERE_SECONDS = 35;
/** A session's hooks may send a minute this late, so the hour is summed again now and then; between, only the newest minutes are. */
const LATE_MINUTES = 61;
const NEWEST_MINUTES = 3;
const LATE_EVERY = 6;
/** How far back the first count after a quiet spell reads: the card's two days. */
const CATCH_UP_DAYS = 3;
/** A chat is active while Sprout works in it, and this long after anything moved in it. */
const CHAT_MINUTES = 5;

/** Sums every agent's newest minutes into the hub's, from the last minute kept. Every writer takes the minutes in one order, so two at once wait and never lock each other out. */
export async function sumMinutes(db: Db, orgId: string, minutes: number): Promise<void> {
  await db.query(
    `insert into hub_pulse (org_id, minute, events)
     select org_id, minute, sum(events) from agent_pulse
      where org_id = $1 and minute >= greatest(now() - make_interval(days => $3),
        least(now(), coalesce((select max(minute) from hub_pulse where org_id = $1), '-infinity')) - make_interval(mins => $2))
      group by org_id, minute order by minute
     on conflict (org_id, minute) do update set events = excluded.events where hub_pulse.events <> excluded.events`,
    [orgId, minutes, CATCH_UP_DAYS],
  );
}

/** The last hour as the graph's bars, the oldest first; the last one is still filling. */
async function barsOf(db: Db, orgId: string): Promise<number[]> {
  const rows = await db.query<{ m: string | number; events: number }>('select (extract(epoch from minute) / 60)::bigint as m, events from hub_pulse where org_id = $1 and minute > now() - make_interval(mins => $2)', [orgId, BARS * BAR_MINUTES]);
  const last = Math.floor(minuteOf(Date.now()) / BAR_MINUTES);
  const bars = Array.from({ length: BARS }, () => 0);
  for (const r of rows) {
    const at = BARS - 1 - (last - Math.floor(Number(r.m) / BAR_MINUTES));
    if (at >= 0 && at < BARS) bars[at]! += r.events;
  }
  return bars;
}

/** The people's Sprout chats at work: a turn runs in it, or it moved in the last few minutes. A chat that is a builder or a job is counted with the builders, or not at all. */
async function chatsAtWork(db: Db, orgId: string): Promise<number> {
  const row = await maybe<{ n: number }>(
    db,
    `select count(*)::int as n from sprout_conversation_rows
      where org_id = $1 and updated_at > now() - interval '1 day' and (state = 'working' or updated_at > now() - make_interval(mins => $2))
        and job_run is null and coalesce(works, '') not in ('start', 'refresh')`,
    [orgId, CHAT_MINUTES],
  );
  return row?.n ?? 0;
}

async function peopleHere(db: Db, orgId: string): Promise<number> {
  const row = await maybe<{ n: number }>(db, 'select count(distinct u)::int as n from hub_here h cross join unnest(h.users) u where h.org_id = $1 and h.at > now() - make_interval(secs => $2)', [orgId, HERE_SECONDS]);
  return row?.n ?? 0;
}

/** Counts the hub as it is now. */
export async function countHub(db: Db, orgId: string): Promise<HubPulseNow> {
  const [bars, builders, chats, people] = await Promise.all([barsOf(db, orgId), buildersAtWork(db, orgId), chatsAtWork(db, orgId), peopleHere(db, orgId)]);
  return { bars, builders: builders.length, chats, ...(people >= FEW_PEOPLE ? { people } : {}) };
}

/** One organization's open pages in this process. */
interface Room {
  /** Each open stream, and the person it counts as here; nobody for a stream no person looks through as themselves. */
  readonly streams: Map<(said: HubPulseNow) => void, string | undefined>;
  last: HubPulseNow | undefined;
  beats: number;
  unlisten: (() => Promise<void>) | undefined;
}

export class HubPulse {
  private readonly process = crypto.randomUUID();
  private readonly rooms = new Map<string, Room>();
  private readonly live: Live;
  private timer: ReturnType<typeof setInterval> | undefined;
  constructor(private readonly ctx: HubPulseCtx) {
    this.live = createLive(ctx.db, ctx.log, HUB_CHANNEL_PREFIX);
  }

  /** Hands a page the hub's pulse now and each time it is counted, until the returned call. */
  async join(p: Principal, send: (said: HubPulseNow) => void): Promise<() => void> {
    const { orgId } = p;
    let room = this.rooms.get(orgId);
    const first = !room;
    if (!room) this.rooms.set(orgId, (room = { streams: new Map(), last: undefined, beats: 0, unlisten: undefined }));
    const own = room;
    // Someone looking as another person is not that person, and a token is nobody.
    own.streams.set(send, p.viewAs || p.token ? undefined : p.userId);
    if (first) {
      own.unlisten = await this.live.subscribe(orgId, (payload) => this.heard(own, payload));
      await this.beat(orgId, own);
      if (!this.timer) {
        this.timer = setInterval(() => void this.ctx.load.loop('hub pulse', () => this.beatAll()), BEAT_MS);
        (this.timer as { unref?: () => void }).unref?.();
      }
    } else if (own.last) send(own.last);
    return () => {
      own.streams.delete(send);
      if (own.streams.size === 0) this.close(orgId, own);
    };
  }

  /** The hub's pulse for one read: what the open pages were last told, or a count made now when none is open. */
  async now(orgId: string): Promise<HubPulseNow> {
    const last = this.rooms.get(orgId)?.last;
    if (last) return last;
    await sumMinutes(this.ctx.db, orgId, LATE_MINUTES);
    return countHub(this.ctx.db, orgId);
  }

  /** Every organization with a page open here beats once. */
  async beatAll(): Promise<void> {
    for (const [orgId, room] of this.rooms) await this.beat(orgId, room);
  }

  /** Says who is here, and counts the hub for every process when none did in this beat. */
  private async beat(orgId: string, room: Room): Promise<void> {
    const { db, log } = this.ctx;
    try {
      const users = [...new Set([...room.streams.values()].filter((u) => u !== undefined))];
      await db.query('insert into hub_here (process, org_id, users) values ($1, $2, $3) on conflict (org_id, process) do update set users = excluded.users, at = now()', [this.process, orgId, users]);
      const mine = await db.query(
        `insert into hub_pulse_told (org_id, at) values ($1, now())
         on conflict (org_id) do update set at = now() where hub_pulse_told.at < now() - make_interval(secs => $2) returning org_id`,
        [orgId, COUNT_SECONDS],
      );
      if (mine.length) await this.count(orgId, room.beats++ % LATE_EVERY === 0 ? LATE_MINUTES : NEWEST_MINUTES);
      else if (!room.last) {
        const told = await maybe<{ said: unknown }>(db, 'select said from hub_pulse_told where org_id = $1', [orgId]);
        const said = HubPulseSchema.safeParse(told?.said);
        if (said.success) this.tell(room, said.data);
      }
    } catch (err) {
      log.warn('hub.pulse.failed', { orgId, error: err });
    }
  }

  private async count(orgId: string, minutes: number): Promise<void> {
    const { db } = this.ctx;
    await db.query('delete from hub_here where org_id = $1 and at < now() - make_interval(secs => $2)', [orgId, HERE_SECONDS]);
    await sumMinutes(db, orgId, minutes);
    const said = JSON.stringify(await countHub(db, orgId));
    await db.query('update hub_pulse_told set said = $2::jsonb where org_id = $1', [orgId, said]);
    await db.notify(channelName(HUB_CHANNEL_PREFIX, orgId), said);
  }

  private heard(room: Room, payload: string): void {
    this.tell(room, HubPulseSchema.parse(JSON.parse(payload)));
  }

  private tell(room: Room, said: HubPulseNow): void {
    room.last = said;
    for (const send of room.streams.keys()) send(said);
  }

  /** The last page here closed: this process holds nobody of the organization, and hears nothing of it. */
  private close(orgId: string, room: Room): void {
    if (this.rooms.get(orgId) === room) this.rooms.delete(orgId);
    if (!this.rooms.size) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    // The database may already be closing (the pod stops), and a row left behind lapses by itself.
    const quiet = (err: unknown): void => this.ctx.log.debug('hub.pulse.leave.failed', { orgId, error: err });
    room.unlisten?.().catch(quiet);
    this.ctx.db.query('delete from hub_here where org_id = $1 and process = $2', [orgId, this.process]).catch(quiet);
  }
}

const pulses = new WeakMap<Db, HubPulse>();

/** This process's one pulse for its database. */
export function hubPulse(ctx: HubPulseCtx): HubPulse {
  let p = pulses.get(ctx.db);
  if (!p) pulses.set(ctx.db, (p = new HubPulse(ctx)));
  return p;
}
