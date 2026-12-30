/**
 * What each person used on their own computer, as their machines told
 * Tally: every plugin, skill, and tool server, how often, and the last day.
 * A person Tally does not name sent nothing, so what they used is not
 * known, and never said to be unused.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { tallyRead, type TallyRead } from './tally.ts';

/** How many days of use the admins' page counts. */
export const USE_DAYS = 30;

const UsesSchema = z.object({
  people: z.array(z.object({ person: z.string(), uses: z.array(z.object({ kind: z.string(), name: z.string(), count: z.number(), last: z.string().optional() })).nullish() })),
});

/** By address, in lower case: each tool's uses, by its name. */
export type Uses = ReadonlyMap<string, ReadonlyMap<string, number>>;

export const usesRead = (ctx: AppContext, now = Date.now()): Promise<TallyRead<Uses>> =>
  tallyRead(
    ctx,
    '/v1/agents/people/uses',
    { days: USE_DAYS },
    (raw, at) => {
      const out = new Map<string, Map<string, number>>();
      for (const p of UsesSchema.parse(raw).people) {
        const mine = out.get(p.person.toLowerCase()) ?? new Map<string, number>();
        // A skill of a plugin is named plugin:skill, and is a use of the plugin.
        for (const u of p.uses ?? []) {
          const name = u.name.toLowerCase().split(':')[0]!;
          mine.set(name, (mine.get(name) ?? 0) + u.count);
        }
        out.set(p.person.toLowerCase(), mine);
      }
      return { read: new Date(at), value: out };
    },
    now,
  );
