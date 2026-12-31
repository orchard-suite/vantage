/**
 * The order a list shows its rows in (VAN-3042, VAN-3211): the one place a
 * query's sort becomes SQL, read by `find` and by every surface that
 * pages a list itself.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { forecastOf } from '../forecast/plan.ts';
import { lineupPlaces, lineupSql } from '../steering/load.ts';
import { lineupOf } from '../steering/rules.ts';
import { ASKED_COUNT } from './asker-read.ts';
import { kindNamed } from './kinds.ts';
import { horizonOf, orderSql } from './rank.ts';
import { nearestFirst } from './request-queue.ts';
import { isRequest } from './risk.ts';
import type { FindQuery } from './where.ts';

/**
 * How a list orders its rows. A list of one kind shows the kind's order: by
 * horizon in its choice order when it has one, then by rank, then newest
 * first, so an unranked kind of work reads newest first as it always has.
 * A kind of request reads the nearest target first (VAN-3155 point 16), to
 * whoever works in its space. A list across kinds reads newest first. One plan's work reads in the
 * order its person gave. A query's sort names another order, and `-`
 * turns it round; the key breaks every tie.
 */
export async function orderOf(ctx: AppContext, p: Principal, q: FindQuery, params: unknown[], spaces: readonly string[]): Promise<string> {
  const by = q.sort?.by ?? (q.plan && q.plan !== 'any' && q.plan !== 'none' ? 'plan' : q.kinds?.length === 1 ? 'rank' : 'updated');
  const turn = (col: string, natural: 'asc' | 'desc'): string => `${col} ${(natural === 'asc') !== !!q.sort?.desc ? 'asc nulls last' : 'desc nulls last'}`;
  /** Requests by what is owed next; one in a space the reader does not work in reads as owed nothing. */
  const nearest = async (kindId?: string): Promise<string> => {
    params.push(await nearestFirst(ctx.db, p.orgId, spaces, kindId));
    return turn(`array_position($${params.length}::text[], i.id)`, 'asc');
  };
  switch (by) {
    case 'target':
      return `${await nearest()}, i.active_at desc, i.key`;
    case 'plan':
      return `${turn('i.plan_rank', 'asc')}, i.key`;
    case 'updated':
      return `${turn('i.active_at', 'desc')}, i.key`;
    case 'created':
      return `${turn('i.created_at', 'desc')}, i.key`;
    case 'age':
      return `${turn('i.state_since', 'asc')}, i.key`;
    case 'key':
      return `${turn("split_part(i.key, '-', 1)", 'asc')}, ${turn('i.number', 'asc')}`;
    case 'asked':
      return `${turn(ASKED_COUNT, 'desc')}, i.key`;
    case 'forecast': {
      const fc = await forecastOf(ctx.db, p.orgId);
      params.push(Object.entries(fc.items).sort((a, b) => a[1].p85.localeCompare(b[1].p85) || a[1].p50.localeCompare(b[1].p50)).map(([id]) => id));
      return `${turn(`array_position($${params.length}::text[], i.id)`, 'asc')}, i.key`;
    }
    case 'lineup': {
      // A scope's lineup (VAN-3086), spread down the parts of each lined-up item; the rest after it, newest first.
      const scope = q.sort?.scope ?? q.scope;
      if (!scope) throw badRequest('sort: lineup orders by one scope\'s lineup; name the scope with scope: <id> (guide#steering-a-department)');
      const places = await lineupPlaces(ctx.db, await lineupOf(ctx.db, p.orgId, scope));
      return `${lineupSql(places, params, !!q.sort?.desc)}, i.updated_at desc, i.key`;
    }
    case 'rank': {
      if (q.kinds?.length !== 1) return 'i.updated_at desc, i.key';
      const kind = await kindNamed(ctx.db, p.orgId, q.kinds[0]!);
      const own = orderSql(!!(kind && horizonOf(kind.definition)));
      return kind && isRequest(kind.definition) && !q.sort && spaces.includes(kind.workspace_id) ? `${await nearest(kind.id)}, ${own}` : own;
    }
  }
}
