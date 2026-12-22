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
import { z } from 'zod';
import type { Activity } from './activity.ts';

const on = (v: boolean) => z.boolean().default(v);
const both = z.object({ in: on(true), out: on(true) }).strict().default({ in: true, out: true });

/** Each lane's picks. Every field has its default, so a pick a later release adds reads as its default in a saved value. */
export const DayLanesSchema = z
  .object({
    comms: z
      .object({
        mail: both,
        chats: both,
        channels: both,
        /** No bots, apps, workflows, alert mailboxes, or card-only posts. */
        people: on(true),
        /** People outside the organization. */
        outside: on(true),
        /** Channel posts: every person's post, or only those that name the person or sit in a thread they posted in. */
        posts: z.enum(['all', 'mine']).default('all'),
        /** Mail in Focused alone, leaving out Other. */
        focused: on(false),
        /** Mail that names the person in To or Cc alone, leaving out lists. */
        direct: on(false),
      })
      .strict()
      .default({ mail: { in: true, out: true }, chats: { in: true, out: true }, channels: { in: true, out: true }, people: true, outside: true, posts: 'all', focused: false, direct: false }),
    calendar: z
      .object({ meetings: on(true), calls: on(true), busy: on(true), free: on(false), accepted: on(true), tentative: on(true), declined: on(false), crowd: on(false) })
      .strict()
      .default({ meetings: true, calls: true, busy: true, free: false, accepted: true, tentative: true, declined: false, crowd: false }),
    work: z
      .object({ waiting: on(true), settled: on(true), closed: on(true), approve: on(true), answer: on(true), decide: on(true), do: on(true), byAgent: on(true) })
      .strict()
      .default({ waiting: true, settled: true, closed: true, approve: true, answer: true, decide: true, do: true, byAgent: true }),
    made: z.object({ journal: on(true), delivery: on(true), showcase: on(true) }).strict().default({ journal: true, delivery: true, showcase: true }),
    agents: z.object({ pulse: on(true), runs: z.enum(['all', 'needs']).default('all') }).strict().default({ pulse: true, runs: 'all' }),
  })
  .strict();

export type DayLanes = z.output<typeof DayLanesSchema>;
export type LaneName = keyof DayLanes;

/** Every lane at its default. */
export const DAY_LANES: DayLanes = DayLanesSchema.parse({});

/** A meeting this big is a broadcast more than a conversation: the calendar's crowd pick hides it. */
export const CROWD = 20;

/** What "Real people only" hid: the bots' posts by where they were said, most first, and the alert mails. */
export interface DayHidden {
  readonly bots: readonly { readonly where: string; readonly n: number }[];
  readonly alerts: number;
}

/** Whether a lane's picks differ from its defaults: its button says so. */
export const changed = (lanes: DayLanes, lane: LaneName): boolean => JSON.stringify(lanes[lane]) !== JSON.stringify(DAY_LANES[lane]);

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
  }
}

/** The day as the person's picks show it, and what "Real people only" hid. */
export function laneFilter(activity: readonly Activity[], lanes: DayLanes): { readonly activity: Activity[]; readonly hidden: DayHidden } {
  const kept: Activity[] = [];
  const bots = new Map<string, number>();
  let alerts = 0;
  for (const a of activity) {
    const s = shows(a, lanes);
    if (s === true) kept.push(a);
    else if (s === 'alert') alerts++;
    else if (s === 'bot') bots.set(a.channel ?? a.title, (bots.get(a.channel ?? a.title) ?? 0) + 1);
  }
  return { activity: kept, hidden: { bots: [...bots].map(([where, n]) => ({ where, n })).sort((a, b) => b.n - a.n || a.where.localeCompare(b.where)), alerts } };
}
