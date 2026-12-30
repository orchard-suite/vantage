/** Sprout's own place on the Control room (VAN-5048): four numbers, the worst trouble, and what waits on an admin. */
import type { AppContext } from '../../context.ts';
import { dayOf, monthStart } from '../../day.ts';
import { chatsOn, sproutSettings } from '../../sprout/settings.ts';
import type { SproutBand } from '../hub-map-shape.ts';
import { sproutHref } from '../sprout-paths.ts';
import { appTitles, count, countsIn, dollars, lastDays, peopleUse, share, usedIn, usedOf } from './facts.ts';
import { asShare } from './home.ts';
import { sproutNeeds, type SproutNeed } from './needs.ts';
import { failsIn, grave, problemName, troubleIn } from './trouble.ts';

export interface SproutFacts {
  readonly band: SproutBand;
  /** What the settings say to tell the admins of. */
  readonly needs: readonly SproutNeed[];
}

const OFF: SproutBand = { href: sproutHref(), on: false, stats: [], troubled: 0 };

/** `map` is false for the Inbox's Admin lane, which shows no number of the band. */
export async function sproutFacts(ctx: AppContext, orgId: string, map: boolean): Promise<SproutFacts> {
  const db = ctx.dbRead;
  const s = await sproutSettings(db, orgId);
  if (!chatsOn(s)) return { band: OFF, needs: [] };
  const needs = (await sproutNeeds(ctx, orgId, s)).filter((n) => n.told === undefined || s.tellAdmins[n.told]);
  if (!map) return { band: OFF, needs };
  const week = lastDays(7);
  const today = dayOf();
  const [now, month, folk, used, fails, title] = await Promise.all([countsIn(db, orgId, week), countsIn(db, orgId, { from: dayOf(monthStart()), to: today }), peopleUse(db, orgId, s, today), usedIn(db, orgId, [week]), failsIn(db, orgId, week), appTitles(db, orgId)]);
  const trouble = (await troubleIn(db, orgId, now, fails)).filter(grave);
  const calls = now.calls();
  const finished = now.finished();
  return {
    needs,
    band: {
      href: sproutHref(),
      on: true,
      troubled: new Set(trouble.map((t) => t.app)).size,
      ...(trouble[0] ? { trouble: `${problemName(trouble[0], title)} is failing` } : {}),
      stats: [
        { label: 'Used it this week', value: `${count(usedOf(folk, used[0]!))} of ${count(folk.filter((u) => u.has).length)}` },
        { label: 'Answers that finished', value: finished === undefined ? 'None yet' : asShare(finished) },
        { label: 'Tool calls that failed', value: calls.n ? share(calls.fails, calls.n) : 'None yet' },
        { label: 'Spent this month', value: dollars(month.total('turn')) },
      ],
    },
  };
}
