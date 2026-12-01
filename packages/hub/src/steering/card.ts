/**
 * What a steering scope's card says of each program under it (VAN-3086):
 * items in progress against its cap, when it was last touched, this
 * month's share of the scope's claims against its target, and whether it
 * has gone quiet. Counted over the items the reader may see.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { rollUp, scopeFacts } from './load.ts';
import { limitsOf, parentsOf, steeringOf } from './rules.ts';

const DAY = 86_400_000;

export interface ProgramSteer {
  /** The program's line, in words. */
  readonly text: string;
  /** Untouched for the scope's quiet days or more. */
  readonly quiet: boolean;
}

/** Each program's line, by scope id; undefined when the scope does not steer. */
export async function programSteering(ctx: AppContext, p: Principal, dept: string, programs: readonly string[], now = new Date()): Promise<Map<string, ProgramSteer> | undefined> {
  const s = (await steeringOf(ctx.dbRead, p.orgId)).get(dept);
  if (!s) return undefined;
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const [facts, parents] = await Promise.all([scopeFacts(ctx.dbRead, p.orgId, vis), parentsOf(ctx.dbRead, p.orgId)]);
  const whole = rollUp(facts, parents, dept).month;
  const out = new Map<string, ProgramSteer>();
  for (const id of programs) {
    const f = rollUp(facts, parents, id);
    const l = limitsOf(s.rules, id);
    const idle = f.touched ? Math.floor((now.getTime() - f.touched) / DAY) : undefined;
    const quiet = s.rules.quiet_days !== undefined && (idle === undefined || idle >= s.rules.quiet_days);
    const share = whole ? Math.round((f.month * 100) / whole) : 0;
    const said = [
      `${f.load} in progress${l.cap !== undefined ? ` of ${l.cap}` : ''}${l.floor !== undefined ? `, floor ${l.floor}` : ''}`,
      f.touched ? `touched ${dayOf(new Date(f.touched))}` : 'never touched',
      `${share}% of this month's claims${l.share !== undefined ? ` against ${l.share}%` : ''}`,
      ...(quiet ? [`quiet: ${idle === undefined ? 'no item touched' : `untouched ${idle} days`}`] : []),
    ];
    out.set(id, { text: said.join('; '), quiet });
  }
  return out;
}
