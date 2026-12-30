/**
 * The check on a saved `day.lanes` preference (VAN-5056). It lives apart
 * from the lanes' filter, which the pages run too, so no page carries zod.
 */
import { z } from 'zod';
import { DAY_LANES, type DayLanes } from './lanes.ts';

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
      .default(DAY_LANES.comms),
    calendar: z
      .object({ meetings: on(true), calls: on(true), busy: on(true), free: on(false), accepted: on(true), tentative: on(true), declined: on(false), crowd: on(false) })
      .strict()
      .default(DAY_LANES.calendar),
    work: z
      .object({ waiting: on(true), settled: on(true), closed: on(true), approve: on(true), answer: on(true), decide: on(true), do: on(true), byAgent: on(true) })
      .strict()
      .default(DAY_LANES.work),
    made: z.object({ journal: on(false), delivery: on(true), showcase: on(true) }).strict().default(DAY_LANES.made),
    agents: z.object({ pulse: on(true), runs: z.enum(['all', 'needs']).default('all') }).strict().default(DAY_LANES.agents),
    calls: z.object({ mine: on(true), peers: on(true), queues: on(true) }).strict().default(DAY_LANES.calls),
  })
  .strict();

/** The check reads out exactly the lanes' shape, so the two never drift. */
type Checked = z.output<typeof DayLanesSchema> extends DayLanes ? (DayLanes extends z.output<typeof DayLanesSchema> ? true : never) : never;
const checked: Checked = true;
void checked;
