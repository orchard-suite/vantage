/**
 * The person's teams' channels as a source of their day (VAN-3157,
 * VAN-5056): each post and reply said in a channel of a team they are in,
 * shared channels among them, read on Graph as the person through their
 * own reads at the gate, marked as the Teams chats are
 * (`microsoft-teams.ts`). A post names the person when it mentions them,
 * and joins them when it is in a thread they posted in, so the person's
 * filter can keep only those (`../lanes.ts`).
 *
 * A busy person sits in many channels, so a read is bounded. Their teams
 * and channels are listed once an hour. Each read reads every channel it
 * never read and then the ones read longest ago, at most a few, and answers
 * the rest from what it read last, kept in memory for the day it read.
 * A channel's read is its newest posts with their replies; a thread whose
 * first post is older than those is not seen.
 */
import type { Activity, DaySource, DayWindow, ProductCall } from '../activity.ts';
import { GRAPH } from './microsoft.ts';
import { pairSaid, saidOf, teamsSelf, type List, type TeamsMessage, type TeamsSelf } from './microsoft-teams.ts';

/** How long a person's list of teams and channels is kept before it is read again. */
const LIST_MS = 3_600_000;
/** The most channels a person's day reads, and how many already read it reads again each time. */
const CHANNELS = 60;
const AGAIN = 12;
/** A channel's newest posts a read takes, each with its replies. */
const POSTS = '50';
const KEPT = 4096;

interface Team {
  readonly id: string;
  readonly displayName?: string;
}
interface Channel {
  readonly id: string;
  readonly displayName?: string;
}
/** A channel the person is in, by its team. */
export interface Room {
  readonly team: string;
  readonly channel: string;
  /** "Team › Channel". */
  readonly name: string;
}

const lists = new Map<string, { readonly at: number; readonly rooms: readonly Room[] }>();
const reads = new Map<string, { readonly at: number; readonly said: readonly Activity[] }>();

/** Forgets every list and read the source keeps; a test starts clean with it. */
export function forgetChannels(): void {
  lists.clear();
  reads.clear();
}

const keep = <V>(m: Map<string, V>, k: string, v: V): void => {
  m.set(k, v);
  if (m.size > KEPT) m.delete(m.keys().next().value!);
};

/** A list, or none when the person's tools do not reach it or Graph refused it. */
const listOf = async <T>(call: ProductCall, path: string, query?: Readonly<Record<string, string>>): Promise<readonly T[] | undefined> => {
  const got = await call(path, query).catch(() => undefined);
  return got && got.status < 300 ? ((got.body as List<T>).value ?? []) : undefined;
};

/** The teams the person belongs to; a person whose tools reach no team is told so by the gate's refusal. */
async function teamsOf(call: ProductCall): Promise<readonly Team[]> {
  const shared = await listOf<Team>(call, '/v1.0/me/teamwork/associatedTeams');
  if (shared) return shared;
  const got = await call('/v1.0/me/joinedTeams');
  if (got.status >= 300) throw new Error(`Graph answered ${got.status} at /v1.0/me/joinedTeams`);
  return (got.body as List<Team>).value ?? [];
}

/**
 * The channels the person is in: every team they belong to, with the
 * teams whose shared channels they are in where their tools read those, and
 * each team's channels, shared ones among them.
 */
export async function roomsOf(call: ProductCall, person: string | undefined, now: number): Promise<readonly Room[]> {
  const kept = person ? lists.get(person) : undefined;
  if (kept && now - kept.at < LIST_MS) return kept.rooms;
  const teams = await teamsOf(call);
  const each = await Promise.all(
    teams.map(async (t) => {
      const channels = (await listOf<Channel>(call, `/v1.0/teams/${encodeURIComponent(t.id)}/allChannels`)) ?? (await listOf<Channel>(call, `/v1.0/teams/${encodeURIComponent(t.id)}/channels`)) ?? [];
      return channels.map((c): Room => ({ team: t.id, channel: c.id, name: `${t.displayName ?? 'A team'} › ${c.displayName ?? 'a channel'}` }));
    }),
  );
  const rooms = each.flat().filter((r, i, all) => all.findIndex((o) => o.team === r.team && o.channel === r.channel) === i);
  if (person) keep(lists, person, { at: now, rooms });
  return rooms;
}

/** One channel's posts and replies said in the window, each marked by whether it names the person and is in a thread they posted in. */
export function roomDay(posts: readonly TeamsMessage[], room: Room, me: TeamsSelf, w: DayWindow): Activity[] {
  return posts.flatMap((root) => {
    const thread = [root, ...(root.replies ?? [])];
    const joined = !!me.id && thread.some((m) => m.from?.user?.id === me.id && !m.deletedDateTime);
    const where = { conv: `post:${room.team}/${room.channel}/${root.id}`, title: room.name.split(' › ').at(-1)!, channel: room.name, ...(root.webUrl ? { href: root.webUrl } : {}) };
    return thread.flatMap((m) => {
      const mention = !!me.id && (m.mentions ?? []).some((x) => x.mentioned?.user?.id === me.id);
      const a = saidOf(m, where, me, w, { mention, joined });
      return a ? [a] : [];
    });
  });
}

/** Which channels this read reads: every one never read for the day, then those read longest ago, at most `AGAIN` of them. */
export function toRead(rooms: readonly Room[], at: (r: Room) => number | undefined): Room[] {
  const never = rooms.filter((r) => at(r) === undefined);
  const again = rooms.filter((r) => at(r) !== undefined).sort((a, b) => at(a)! - at(b)!);
  return [...never, ...again.slice(0, Math.max(0, AGAIN - never.length))];
}

/** The person's day in their channels: what this read read, and what it read last for the rest. */
export async function channelDay(call: ProductCall, w: DayWindow, person: string | undefined, now: number): Promise<Activity[]> {
  const [rooms, me] = await Promise.all([roomsOf(call, person, now), teamsSelf(call, person)]);
  const mine = rooms.slice(0, CHANNELS);
  const key = (r: Room): string => `${person ?? ''}\n${w.day}\n${r.team}/${r.channel}`;
  const read = toRead(mine, (r) => reads.get(key(r))?.at);
  await Promise.all(
    read.map(async (r) => {
      const posts = await listOf<TeamsMessage>(call, `/v1.0/teams/${encodeURIComponent(r.team)}/channels/${encodeURIComponent(r.channel)}/messages`, { $top: POSTS, $expand: 'replies' });
      // A channel that did not answer keeps what it said last.
      if (posts) keep(reads, key(r), { at: now, said: roomDay(posts, r, me, w) });
    }),
  );
  return pairSaid(mine.flatMap((r) => reads.get(key(r))?.said ?? []));
}

export const channelsSource: DaySource = {
  name: 'channels',
  live: true,
  kinds: ['said-in', 'said-out'],
  async read(_ctx, _p, w, tools) {
    const call = tools.reads(GRAPH);
    if (!call) return { activity: [], gap: tools.gap ?? (tools.behind?.(GRAPH) ? 'waiting' : 'unreached') };
    try {
      return { activity: await channelDay(call, w, tools.person, Date.now()) };
    } catch (err) {
      if ((err as Error).message.startsWith('no read of yours')) return { activity: [], gap: tools.behind?.(GRAPH) ? 'waiting' : 'unreached' };
      throw err;
    }
  },
};
