/**
 * What the hub says of itself to an admin (VAN-5048 point 1): one fact for
 * each of its parts, each from a read the hub keeps already or a count on
 * one table, so the Control room stays cheap on a big hub. Beside them, what
 * Sprout's settings say to tell of, what governance found, and what people
 * changed this week.
 */
import type { AppContext } from '../context.ts';
import { waitingFlows } from '../desk/gates.ts';
import { orgConnectors } from '../sources/repo.ts';
import { orgPublications } from '../publishing/repo.ts';
import { governance, type Governance } from '../governance/model.ts';
import type { LoadView } from '../load/view.ts';
import { loadCopy } from '../load/kept.ts';
import { tellAdmins, type SproutNeed } from './sprout-console/needs.ts';
import { acts } from '../models/agent-acts.ts';
import { monthStart } from '../day.ts';
import { ADMIN_ACTS, agentActs, health, type Health } from './hub-health.ts';
import { peopleActs, type PersonAct } from './changes-data.ts';
import { people, spaces } from '../shared/facts.ts';
import { waitingReleases, type Release } from '../templates/releases.ts';

/** A connector whose last run failed. */
export interface FailedConnector {
  readonly id: string;
  readonly name: string;
  readonly connector: string;
  readonly workspace: string;
  readonly slug: string;
  readonly at: string;
  readonly error: string | null;
}

export interface HubFacts {
  readonly at: Date;
  readonly health: Health;
  readonly load: LoadView;
  readonly connectors: { readonly total: number; readonly byKind: Readonly<Record<string, number>>; readonly failed: readonly FailedConnector[]; readonly waiting: number };
  readonly publications: { readonly total: number; readonly failed: number; readonly waiting: number };
  readonly agents: number;
  /** What agents did to work items today. */
  readonly acted: number;
  /** Personal workspaces a System admin's disabling left with their disabled person, for a Platform admin to take (VAN-2034 point 6). */
  readonly stranded: number;
  readonly tokens: { readonly total: number; readonly forever: number; readonly idle: number };
  readonly jobs: { readonly installs: number; readonly failed: number };
  readonly notices: number;
  readonly sprout: readonly SproutNeed[];
  /** New versions of agents and tools that wait for an admin's yes. */
  readonly releases: readonly Release[];
  readonly registries: number;
  /** Runs of agents that ended this month and sent no cost. */
  readonly unpriced: number;
  readonly governance: Governance;
  /** This week's acts by people, newest first. */
  readonly changes: readonly PersonAct[];
}

const WEEK = 7 * 86_400_000;
/** How many of the week's acts by people the page lists. */
const CHANGES_SHOWN = 8;

const one = async (q: Promise<readonly { readonly n: number }[]>): Promise<number> => (await q)[0]?.n ?? 0;

/** Who reads the facts: the whole Control room, or the Inbox's Admin lane, which reads only what can make a need. */
export type FactsFor = 'page' | 'needs';

export async function hubFacts(ctx: AppContext, orgId: string, reader: string, seesAreas: boolean, now = new Date(), wants: FactsFor = 'page'): Promise<HubFacts> {
  const db = ctx.dbRead;
  const week = new Date(now.getTime() - WEEK);
  const whole = wants === 'page';
  // A count only the page shows; the needs read none of them.
  const count = (sql: string, params: readonly unknown[]): Promise<number> => (whole ? one(db.query(sql, params)) : Promise.resolve(0));
  const [h, load, acted, conns, pubs, flows, g, folk, held] = await Promise.all([
    health(db),
    loadCopy(ctx, orgId, 24).then((c) => c.view),
    whole ? agentActs(db, orgId, now) : 0,
    orgConnectors(db, orgId),
    orgPublications(db, orgId),
    waitingFlows(ctx, orgId),
    governance(db, orgId, now.getTime()),
    people(db, orgId),
    spaces(db, orgId),
  ]);
  const live = held.rows.filter((w) => !w.disabled_at);
  // A live personal space whose owner can no longer sign in.
  const stranded = live.filter((w) => w.kind === 'personal' && w.owner_user_id && folk.byId.get(w.owner_user_id)?.disabled).length;
  const [agents, tokens, forever, idle, installs, failedJobs, notices, sprout, releases, registries, unpriced, changes] = await Promise.all([
    count('select count(*)::int as n from agents where org_id = $1 and revoked_at is null', [orgId]),
    count('select count(*)::int as n from tokens where org_id = $1 and revoked_at is null and (expires_at is null or expires_at > now())', [orgId]),
    one(db.query('select count(*)::int as n from tokens where org_id = $1 and revoked_at is null and expires_at is null', [orgId])),
    count("select count(*)::int as n from tokens where org_id = $1 and revoked_at is null and (expires_at is null or expires_at > now()) and (last_used_at is null or last_used_at < now() - interval '30 days')", [orgId]),
    count('select count(*)::int as n from job_installs where org_id = $1', [orgId]),
    count("select count(*)::int as n from job_history where org_id = $1 and state = 'failed' and updated_at >= $2", [orgId, week]),
    count('select count(*)::int as n from notifications where org_id = $1 and created_at >= $2', [orgId, week]),
    tellAdmins(ctx, orgId, whole),
    waitingReleases(db, orgId),
    count('select count(*)::int as n from decision_registries where org_id = $1', [orgId]),
    one(db.query(`select count(*)::int as n from ${acts('$1')} a where a.type = 'ran' and not a.priced and a.at >= $2`, [orgId, monthStart(now)])),
    whole ? peopleActs(db, orgId, { reader, seesAreas, since: week, whats: ADMIN_ACTS, limit: CHANGES_SHOWN }) : { acts: [], more: false },
  ]);
  const byKind: Record<string, number> = {};
  for (const c of conns) byKind[c.connector] = (byKind[c.connector] ?? 0) + 1;
  const running = conns.filter((c) => c.workspace_live);
  return {
    at: now,
    health: h,
    load,
    connectors: {
      total: conns.length,
      byKind,
      failed: running
        .filter((c) => c.last_run?.status === 'failed')
        .map((c) => ({ id: c.id, name: c.name, connector: c.connector, workspace: c.workspace_name, slug: c.workspace_slug, at: c.last_run!.at, error: c.last_run!.error ?? null }))
        .sort((a, b) => a.at.localeCompare(b.at)),
      waiting: flows.filter((x) => x.kind === 'connector').length,
    },
    publications: { total: pubs.length, failed: pubs.filter((x) => x.last_run?.status === 'failed').length, waiting: flows.filter((x) => x.kind === 'publication').length },
    agents,
    acted,
    stranded,
    tokens: { total: tokens, forever, idle },
    jobs: { installs, failed: failedJobs },
    notices,
    sprout,
    releases,
    registries,
    unpriced,
    governance: g,
    changes: changes.acts,
  };
}
