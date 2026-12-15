/** One conflict between records as its compare view and the Desk's stage read it (VAN-3072). */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { requireDecision } from '../decisions/read.ts';
import { placedByIds, refOf, type PlacedRow } from '../decisions/repo.ts';
import { mayRuleAll } from '../decisions/rule.ts';
import { conflictOf } from '../standards/repo.ts';
import { conflictRulers } from '../conflicts/records.ts';
import { isChallenge, openChallenges } from '../conflicts/challenge.ts';
import { BY_AGENT } from '../conflicts/settle.ts';
import { linksFor } from '../text/links.ts';
import { keysOf } from './decisions-page.ts';
import type { ConflictView } from './conflict-page.ts';

/**
 * One conflict as its compare view and the Desk's stage read it: each record
 * is read as its own page would be, so a reader who may not open one may not
 * compare it; and whether the reader settles it.
 */
export async function conflictView(ctx: AppContext, p: Principal, n: number): Promise<ConflictView> {
  const conflict = Number.isInteger(n) && n > 0 ? await conflictOf(ctx.dbRead, p.orgId, n) : undefined;
  if (!conflict || conflict.kind !== 'records') throw new HttpError(404, 'no such conflict between records');
  const placed = async (row: PlacedRow) => ({ row, workspace: (await requireDecision(ctx, p, refOf(row), 'viewer')).workspace });
  const rows = new Map((await placedByIds(ctx.dbRead, p.orgId, [...conflict.lines, ...(conflict.pick?.by ? [conflict.pick.by] : [])])).map((r) => [r.id, r]));
  const records = await Promise.all(conflict.lines.flatMap((id) => (rows.has(id) ? [placed(rows.get(id)!)] : [])));
  const by = conflict.pick?.by && rows.has(conflict.pick.by) ? await placed(rows.get(conflict.pick.by)!) : undefined;
  const sides = records.map((r) => r.row);
  const links = await linksFor(ctx, p, keysOf(conflict.why, conflict.evidence ?? '', conflict.against ?? '', conflict.pick?.reason ?? '', conflict.pick?.old ?? '', conflict.pick?.new ?? '', ...(conflict.passages ?? []).map((x) => x.quote), ...sides.map((r) => r.decision)), sides[0]?.registry_id);
  const others = isChallenge(conflict) && conflict.state === 'open' ? ((await openChallenges(ctx.dbRead, p.orgId, conflict.lines)).get(conflict.lines[0]!)?.length ?? 1) - 1 : 0;
  return { c: conflict, records, ...(by ? { by } : {}), ...(others > 0 ? { others } : {}), rulers: (await conflictRulers(ctx.dbRead, p.orgId, sides)).names, rules: (conflict.state === 'open' || conflict.ruled_by === BY_AGENT) && (await mayRuleAll(ctx.dbRead, p, sides)), links };
}
