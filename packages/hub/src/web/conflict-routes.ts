/**
 * The compare view of one conflict between records (VAN-3072), at
 * /conflicts/:n. Anyone who may read its records reads it; a person who
 * rules every record settles it there, through POST /api/v1/conflicts/:n/rule.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeUser } from './home.ts';
import { memberWorkspaces } from '../authz.ts';
import { HttpError, unauthorized } from '../http.ts';
import { appPage } from './frame.ts';
import { frameWorkspaces } from './home.ts';
import { homeDocuments } from './home-data.ts';
import { requireDecision } from '../decisions/read.ts';
import { placedByIds, refOf, type PlacedRow } from '../decisions/repo.ts';
import { mayRuleAll } from '../decisions/rule.ts';
import { conflictOf } from '../standards/repo.ts';
import { conflictRulers } from '../conflicts/records.ts';
import { linksFor } from '../text/links.ts';
import { keysOf } from './decisions-page.ts';
import { conflictBody, CONFLICT_SCRIPT, type ConflictView } from './conflict-page.ts';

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
  return { c: conflict, records, ...(by ? { by } : {}), rulers: (await conflictRulers(ctx.dbRead, p.orgId, sides)).names, rules: conflict.state === 'open' && (await mayRuleAll(ctx.dbRead, p, sides)), links };
}

export function conflictRoutes(ctx: AppContext, frameUser: (p: Principal) => Promise<HomeUser>, agents: AgentSetup): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/conflicts/:n', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const n = Number(c.req.param('n'));
    const view = await conflictView(ctx, p, n);
    const records = view.records;
    const body = conflictBody(view);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, await homeDocuments(ctx.dbRead, workspaces, p), p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: `Conflict ${n}: ${records.map((r) => refOf(r.row)).join(' and ')}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'home' }, agents, body }, CONFLICT_SCRIPT));
  });

  return app;
}
