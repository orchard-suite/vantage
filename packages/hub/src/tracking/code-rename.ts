/**
 * A space's key code, renamed (VAN-3144). Its owner picks the code its
 * work carries. Every key in the space follows at once, and each key an
 * item held before still finds it: the code given up is retired, and
 * nothing else ever takes it. A person's own space keeps the code grown
 * from their sign-in name, and a space that mirrors a tracker keeps the
 * tracker's keys.
 */
import { audit } from '../audit.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner, requireWorkspace } from '../authz.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { checkCode, codeOf, codeRow, codeTaken, spaceSeries } from './codes.ts';

export interface CodeChange {
  readonly slug: string;
  readonly code: string;
  /** The code its keys carried before. */
  readonly from: string;
  readonly changed: boolean;
}

/** Why a space's code is not set by hand, or undefined when its owner may set it. */
export async function codeFixed(db: AppContext['db'], ws: { readonly id: string; readonly kind: string }): Promise<string | undefined> {
  if (ws.kind === 'personal') return "A personal space's code comes from its person's sign-in name.";
  if (await maybe(db, 'select 1 as x from workspace_mirrors where workspace_id = $1 and live', [ws.id])) return "A space that mirrors a tracker keeps the tracker's keys.";
  return undefined;
}

/** Renames a space's key code: its owner's or an org admin's act. */
export async function renameCode(ctx: AppContext, p: Principal, by: string, slug: string, text: string): Promise<CodeChange> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer', { over: 'membership' });
  if (!isWorkspaceOwner(p, ws)) throw forbidden('only the workspace owner and org admins rename its key code');
  const fixed = await codeFixed(ctx.db, ws);
  if (fixed) throw badRequest(fixed);
  const code = checkCode(text);
  const change = await ctx.db.transaction(async (tx): Promise<CodeChange> => {
    const series = await spaceSeries(tx, ws.id);
    const from = await codeOf(tx, series);
    if (from === code) return { slug: ws.slug, code, from, changed: false };
    // A code this space's own series gave up may come back: its keys named the same items.
    const row = await codeRow(tx, p.orgId, code);
    const own = row?.retired_at && row.series_id === series && row.home_id === series;
    const taken = own ? undefined : await codeTaken(tx, p.orgId, code);
    if (taken === 'registry') throw new HttpError(409, `${code} is the prefix of a registry of records; pick another code`);
    if (taken === 'code') throw new HttpError(409, `${code} is the code of other work in this organization; pick another code`);
    if (taken === 'retired') throw new HttpError(409, `${code} named items once, and their old keys still open them; pick another code`);
    await tx.query('update key_codes set retired_at = now() where org_id = $1 and code = $2', [p.orgId, from]);
    if (own) await tx.query('update key_codes set retired_at = null where org_id = $1 and code = $2', [p.orgId, code]);
    else await tx.query('insert into key_codes (org_id, code, series_id, home_id) values ($1, $2, $3, $3)', [p.orgId, code, series]);
    await audit(tx, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.code', surface: p.surface, target: `workspace:${ws.id}`, details: { from, to: code } });
    return { slug: ws.slug, code, from, changed: true };
  });
  if (change.changed) ctx.log.info('space.code.renamed', { workspaceId: ws.id, from: change.from, to: change.code });
  return change;
}
