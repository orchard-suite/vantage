/**
 * What the Organization room reads (VAN-5048 points 4 and 7): the scope
 * tree as the Governance screen reads it, with who may change each scope;
 * every space and the scope or program it serves; what each space spent
 * this month, agents' priced work and job runs together; every grant; and
 * the governance findings, each tied to the space it names when it names
 * one. A steward reads only the scopes they may change.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { governanceView, type GovernanceView } from '../scopes/governance-write.ts';
import { access, type Access } from '../governance/access.ts';
import { governance, type Governance } from '../governance/model.ts';
import { acts } from '../models/agent-acts.ts';
import { monthStart } from '../day.ts';
import { liveInstalls } from '../jobs/install.ts';
import { metered } from '../jobs/view.ts';
import { can } from '../roles.ts';

export interface OrgSpace {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** The scopes it serves: its own scope and the program it names. */
  readonly scopes: readonly string[];
}

/** An install's month, for a scope's jobs and spend. */
export interface OrgJob {
  readonly template: string;
  readonly workspace: string;
  readonly usd: number;
  readonly runs: number;
  readonly failed: number;
}

export interface OrgFacts {
  readonly view: GovernanceView;
  /** The scopes the reader sees: every one for an admin or an org reader, the ones they may change for a steward. */
  readonly visible: ReadonlySet<string>;
  readonly spaces: readonly OrgSpace[];
  /** What agents' priced work cost in each space this month, in US dollars, by slug. */
  readonly agents: ReadonlyMap<string, number>;
  readonly jobs: readonly OrgJob[];
  readonly access: Access;
  /** The governance findings, rulers, and proposals waiting. */
  readonly governance: Governance;
  /** Recent reorganizations, newest first. */
  readonly moved: readonly { readonly id: string; readonly message: string; readonly by: string | null; readonly at: Date; readonly undone: boolean; readonly moves: number }[];
}

/** The most recent reorganizations the room lists. */
const MOVED = 12;

export async function orgFacts(ctx: AppContext, p: Principal): Promise<OrgFacts> {
  const view = await governanceView(ctx, p);
  const db = ctx.dbRead;
  const [spaces, agents, jobs, a, g, moved] = await Promise.all([
    db.query<{ id: string; slug: string; name: string; scope: string | null; program: string | null }>("select id, slug, name, scope, program from workspaces where org_id = $1 and kind = 'team' and disabled_at is null order by name", [p.orgId]),
    db.query<{ slug: string; usd: string }>(
      `select w.slug, sum(a.amount)::text as usd from ${acts('$1')} a join item_kinds k on k.id = a.kind_id join workspaces w on w.id = k.workspace_id
        where a.type = 'ran' and a.priced and a.currency = 'USD' and a.at >= $2 group by 1`,
      [p.orgId, monthStart()],
    ),
    jobsOf(ctx, p.orgId),
    access(db, p.orgId),
    governance(db, p.orgId),
    db.query<{ id: string; message: string; by: string | null; at: Date; undone: boolean; moves: number }>(
      `select r.id, r.message, coalesce(lower(u.email), u.display_name) as by, r.created_at as at, r.undone_by is not null as undone, jsonb_array_length(coalesce(r.report -> 'moves', '[]'::jsonb))::int as moves
         from reorganizations r left join users u on u.id = r.by_user_id where r.org_id = $1 order by r.created_at desc limit ${MOVED}`,
      [p.orgId],
    ),
  ]);
  const all = can(p, 'organization', 'read') || p.reader === true;
  return {
    view,
    visible: new Set(all ? view.scopes.map((s) => s.id) : view.leads),
    spaces: spaces.map((s) => ({ id: s.id, slug: s.slug, name: s.name, scopes: [s.scope, s.program].filter((x): x is string => !!x) })),
    agents: new Map(agents.map((r) => [r.slug, Number(r.usd)])),
    jobs,
    access: a,
    governance: g,
    moved: moved.map((m) => ({ ...m, at: new Date(m.at) })),
  };
}

async function jobsOf(ctx: AppContext, orgId: string): Promise<OrgJob[]> {
  const read = await metered(ctx, orgId, (await liveInstalls(ctx.db, orgId)).filter((i) => i.mode !== 'live'));
  return read.installs.map((i) => ({ template: i.template, workspace: i.workspace, usd: i.meter?.month ?? 0, runs: i.meter?.runs ?? 0, failed: i.meter?.failed ?? 0 }));
}
