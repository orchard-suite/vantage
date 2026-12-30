/**
 * What waits on an admin on the pages of Admin's menu, so the menu says it
 * from any of them (VAN-5075 point 6): each new version, connector,
 * publication, proposal, and ask that waits for a yes, the problems Sprout
 * has open, and the tokens that never expire. Each count is of what its own
 * page shows, from the same list the Inbox's approvals come from, and only
 * for the rooms the reader may read.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { waitingFlows } from '../desk/gates.ts';
import { can } from '../roles.ts';
import { trialsOn } from '../sprout/watch/trials.ts';
import { waitingReleases } from '../templates/releases.ts';
import { adminRoom, type AdminCount, type AdminPage } from './settings-model.ts';
import { sproutHref } from './sprout-paths.ts';

const COUNTS = `select
  (select count(*)::int from sprout_problems where org_id = $1 and state <> 'closed') as failures,
  (select count(*)::int from sprout_limit_asks where org_id = $1 and state = 'open') as asks,
  (select count(*)::int from tokens where org_id = $1 and revoked_at is null and expires_at is null) as keys,
  (select count(*)::int from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id where d.org_id = $1 and d.status = 'proposed' and w.disabled_at is null) as records`;

type Row = Readonly<Record<'failures' | 'asks' | 'keys' | 'records', number>>;

export async function adminCounts(ctx: AppContext, p: Principal): Promise<Record<string, AdminCount>> {
  const db = ctx.dbRead;
  const [rows, flows, releases, trials] = await Promise.all([db.query<Row>(COUNTS, [p.orgId]), waitingFlows(ctx, p.orgId), waitingReleases(db, p.orgId), trialsOn(db, p.orgId)]);
  const row = rows[0];
  if (!row) return {};
  const agents = releases.filter((r) => r.kind === 'agent').length;
  // The room that reads the page, the page, how many, and what one and many of them say.
  const all: readonly (readonly [AdminPage, string, number, string, string])[] = [
    ['sprout', sproutHref('failures'), row.failures, 'problem is open', 'problems are open'],
    ['sprout', sproutHref('agents'), agents, 'new version waits for a yes', 'new versions wait for a yes'],
    ['sprout', sproutHref('apps'), releases.length - agents, 'new version waits for a yes', 'new versions wait for a yes'],
    ['sprout', sproutHref('limits'), row.asks, 'person asks for a higher limit', 'people ask for a higher limit'],
    ['sprout', sproutHref('versions'), trials.length, 'version on the pilot waits for you to decide', 'versions on the pilot wait for you to decide'],
    ['connectors', adminRoom('connectors')!.href, flows.length, 'waits for approval', 'wait for approval'],
    ['keys', adminRoom('keys')!.href, row.keys, 'token never expires', 'tokens never expire'],
    ['records', adminRoom('records')!.href, row.records, 'proposal waits', 'proposals wait'],
  ];
  return Object.fromEntries(all.filter(([room, , n]) => n > 0 && can(p, room, 'read')).map(([, href, n, one, many]) => [href, { n, says: `${n} ${n === 1 ? one : many}` }]));
}
