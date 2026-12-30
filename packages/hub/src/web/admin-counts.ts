/**
 * What waits on an admin on the pages of Admin's menu, so the menu says it
 * from any of them (VAN-5075 point 6): the problems Sprout has open, the
 * connectors that wait for approval, the tokens that never expire, and the
 * records that wait for a ruling. One trip to the database, each count the
 * one its own page shows, and only for the rooms the reader may read.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { can } from '../roles.ts';
import { adminRoom, type AdminCount, type AdminPage } from './settings-model.ts';
import { sproutHref } from './sprout-paths.ts';

const COUNTS = `select
  (select count(*)::int from sprout_problems where org_id = $1 and state <> 'closed') as failures,
  (select count(*)::int from sources s join workspaces w on w.id = s.workspace_id where s.org_id = $1 and s.approval = 'pending' and w.disabled_at is null) as connectors,
  (select count(*)::int from tokens where org_id = $1 and revoked_at is null and expires_at is null) as keys,
  (select count(*)::int from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id where d.org_id = $1 and d.status = 'proposed' and w.disabled_at is null) as records`;

type Row = Readonly<Record<'failures' | 'connectors' | 'keys' | 'records', number>>;

export async function adminCounts(ctx: AppContext, p: Principal): Promise<Record<string, AdminCount>> {
  const row = (await ctx.dbRead.query<Row>(COUNTS, [p.orgId]))[0];
  if (!row) return {};
  const all: readonly (readonly [AdminPage, string, number, string])[] = [
    ['sprout', sproutHref('failures'), row.failures, row.failures === 1 ? 'problem is open' : 'problems are open'],
    ['connectors', adminRoom('connectors')!.href, row.connectors, row.connectors === 1 ? 'waits for approval' : 'wait for approval'],
    ['keys', adminRoom('keys')!.href, row.keys, row.keys === 1 ? 'token never expires' : 'tokens never expire'],
    ['records', adminRoom('records')!.href, row.records, row.records === 1 ? 'proposal waits' : 'proposals wait'],
  ];
  return Object.fromEntries(all.filter(([room, , n]) => n > 0 && can(p, room, 'read')).map(([, href, n, says]) => [href, { n, says: `${n} ${says}` }]));
}
