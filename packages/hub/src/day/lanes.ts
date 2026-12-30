/**
 * What each lane of Your day shows (VAN-5056): the person's own picks,
 * kept as one preference (`day.lanes`) that follows them to every device.
 * One pure filter reads it, so Today's ribbon, its full day, and the text
 * an agent reads tell the same day. The filter never changes what the hub
 * keeps of the day (VAN-3157): a pick hides and shows, and turning one back
 * shows what it hid at once. What "Real people only" hides is counted by
 * where it was said, so the person can tell a quiet hour from a filtered
 * one.
 */
import type { Activity } from './activity.ts';

/** Mail, chats, or channels: what came in, and what went out. */
interface Both {
  in: boolean;
  out: boolean;
}

/** Each lane's picks. `lanes-schema.ts` checks a saved value against it. */
export interface DayLanes {
  comms: { mail: Both; chats: Both; channels: Both; people: boolean; outside: boolean; posts: 'all' | 'mine'; focused: boolean; direct: boolean };
  calendar: { meetings: boolean; calls: boolean; busy: boolean; free: boolean; accepted: boolean; tentative: boolean; declined: boolean; crowd: boolean };
  work: { waiting: boolean; settled: boolean; closed: boolean; approve: boolean; answer: boolean; decide: boolean; do: boolean; byAgent: boolean };
  made: { journal: boolean; delivery: boolean; showcase: boolean };
  agents: { pulse: boolean; runs: 'all' | 'needs' };
  /** The person's own calls, those a teammate took, and the queues they run. */
  calls: { mine: boolean; peers: boolean; queues: boolean };
}
export type LaneName = keyof DayLanes;
/** Every lane, in the order the day draws them. */
export const LANE_NAMES = ['calendar', 'comms', 'calls', 'work', 'made', 'agents'] as const satisfies readonly LaneName[];

/** Every lane at its default. The pages read it too, so it is plain data; the saved value's check is `lanes-schema.ts`. */
export const DAY_LANES: DayLanes = {
  comms: { mail: { in: true, out: true }, chats: { in: true, out: true }, channels: { in: true, out: true }, people: true, outside: true, posts: 'all', focused: false, direct: false },
  calendar: { meetings: true, calls: true, busy: true, free: false, accepted: true, tentative: true, declined: false, crowd: false },
  work: { waiting: true, settled: true, closed: true, approve: true, answer: true, decide: true, do: true, byAgent: true },
  made: { journal: false, delivery: true, showcase: true },
  agents: { pulse: true, runs: 'all' },
  calls: { mine: true, peers: true, queues: true },
};

/** A meeting this big is a broadcast more than a conversation: the calendar's crowd pick hides it. */
export const CROWD = 20;

/**
 * What "Real people only" hid, most first: a channel's bot posts by the
 * channel, a chat's by the app that sent them (a chat's own name is often
 * only the person's), and the alert mails.
 */
export interface DayHidden {
  readonly bots: readonly { readonly where: string; readonly n: number; readonly chat?: true }[];
  readonly alerts: number;
}

/** Whether a lane's picks differ from its defaults: its button says so. */
export const changed = (lanes: DayLanes, lane: LaneName): boolean => JSON.stringify(lanes[lane]) !== JSON.stringify(DAY_LANES[lane]);

/** Whether a call shows on the person's own row; one to a queue they run shows on the queue's line whether or not it does. */
export const onRow = (a: Activity, l: DayLanes): boolean => !!a.phone?.mine && l.calls.mine && (a.phone.how !== 'peer' || l.calls.peers);

/** Whether the person's picks show a thing, and whether "Real people only" is what hides it. */
function shows(a: Activity, l: DayLanes): boolean | 'bot' | 'alert' {
  const c = l.comms;
  switch (a.kind) {
    case 'mail-in':
      if (!c.mail.in || (!c.outside && a.outside) || (c.focused && a.other) || (c.direct && a.listed)) return false;
      return c.people && a.alert ? 'alert' : true;
    case 'mail-out':
      return c.mail.out && (c.outside || !a.outside);
    case 'said-in':
    case 'said-out': {
      const way = a.kind === 'said-in' ? 'in' : 'out';
      if (!(a.channel ? c.channels : c.chats)[way] || (!c.outside && a.outside)) return false;
      if (a.channel && way === 'in' && c.posts === 'mine' && !a.mention && !a.joined) return false;
      return c.people && a.bot ? 'bot' : true;
    }
    case 'meeting': {
      const k = l.calendar;
      if (!k.meetings || (k.crowd && (a.people ?? 0) > CROWD)) return false;
      if (a.declined) return k.declined;
      if (a.show === 'free') return k.free;
      return a.show === 'tentative' ? k.tentative : k.accepted;
    }
    case 'call':
      return l.calendar.calls;
    case 'entry':
      return a.show === 'free' ? l.calendar.free : l.calendar.busy;
    case 'asked':
      return (a.settled ? l.work.settled : l.work.waiting) && l.work[a.lane ?? 'do'];
    case 'closed':
      return l.work.closed && (l.work.byAgent || !a.byAgent);
    case 'made':
      return l.made[a.made ?? 'delivery'];
    case 'run':
      return l.agents.runs === 'all' || a.run === 'waiting' || a.run === 'stopped';
    case 'phone':
      return onRow(a, l) || (!!a.phone?.owned && l.calls.queues);
  }
}

/** The day as the person's picks show it, and what "Real people only" hid. */
export function laneFilter(activity: readonly Activity[], lanes: DayLanes): { readonly activity: Activity[]; readonly hidden: DayHidden } {
  const kept: Activity[] = [];
  const bots = new Map<string, { where: string; n: number; chat?: true }>();
  let alerts = 0;
  for (const a of activity) {
    const s = shows(a, lanes);
    if (s === true) kept.push(a);
    else if (s === 'alert') alerts++;
    else if (s === 'bot') {
      const by = a.channel ? { where: a.channel } : { where: a.who[0] ?? a.title, chat: true as const };
      const key = `${by.chat ? 'from' : 'in'}:${by.where}`;
      bots.set(key, { ...by, n: (bots.get(key)?.n ?? 0) + 1 });
    }
  }
  return { activity: kept, hidden: { bots: [...bots.values()].sort((a, b) => b.n - a.n || a.where.localeCompare(b.where)), alerts } };
}
