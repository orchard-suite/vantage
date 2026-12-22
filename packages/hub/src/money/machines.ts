/**
 * What each person's machines sent Tally of their agent work, read from
 * Tally (ORC-4016, VAN-5091), for the Money room: each person's month by
 * day at API prices, through the gateway's route alone. A person is the
 * one their device certificate names, by email, else the machine's owner
 * as Tally names it; a machine no one is named for is its own row.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { tallyRead, type TallyRead } from './tally.ts';

const PeopleSchema = z.object({
  month: z.string(),
  people: z.array(
    z.object({
      person: z.string(),
      machines: z.array(z.string()),
      cost: z.number(),
      days: z.array(z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), cost: z.number() })),
    }),
  ),
});

/** One person's month as their machines sent it. */
export interface MachinePerson {
  /** An email (lowercased), an owner's name, or empty for a machine no one is named for. */
  readonly person: string;
  readonly machines: readonly string[];
  readonly usd: number;
  /** Day (YYYY-MM-DD) to US dollars. */
  readonly days: ReadonlyMap<string, number>;
}

export type MachinesRead = TallyRead<readonly MachinePerson[]>;

/** What the machines sent Tally in a month (YYYY-MM). Tally counts it as the posts arrive, so it is read as of now. */
export function machinesRead(ctx: AppContext, month: string, now = Date.now()): Promise<MachinesRead> {
  return tallyRead(
    ctx,
    '/v1/agents/people',
    month,
    (raw, at) => ({
      read: new Date(at),
      value: PeopleSchema.parse(raw).people.map((p) => ({
        person: p.person.includes('@') ? p.person.toLowerCase() : p.person,
        machines: p.machines,
        usd: p.cost,
        days: new Map(p.days.map((d) => [d.day, d.cost])),
      })),
    }),
    now,
  );
}
