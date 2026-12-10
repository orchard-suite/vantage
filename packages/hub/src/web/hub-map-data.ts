/**
 * What the Control room reads (VAN-5048 point 1): one fact per box of the
 * map, each from a read the hub keeps already or a count on one table, so
 * the map stays cheap on a big hub. What comes in: connectors, agents,
 * people, and tokens. What the hub does: its workers, the agent door, the
 * search index, the database, and the file store (the Load view and the
 * newest census). What goes out: jobs, notices, publications, and Sprout.
 * Who runs it: the scope tree, workspaces, records and their rulers, and
 * budgets. Beside them, the governance findings and the week's audit acts.
 */
import type { AppContext } from '../context.ts';
import { orgConnectors } from '../sources/repo.ts';
import { orgPublications } from '../publishing/repo.ts';
import { governance, type Governance } from '../governance/model.ts';
import { loadView, type LoadView } from '../load/view.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { acts } from '../models/agent-acts.ts';
import { monthStart } from '../day.ts';
import { actsByDay, ADMIN_ACTS, health, type Acts, type Health } from './hub-health.ts';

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

/** One act a person did this week: who, by address; what, as the audit names it; and what it touched, by name. */
export interface PersonAct {
  readonly id: string;
  readonly who: string;
  readonly what: string;
  readonly target: string;
  readonly at: Date;
  /** The workspace it archived or deleted, while it is still off, so the act can be undone by a restore. */
  readonly restores?: string;
}

export interface HubFacts {
  readonly at: Date;
  readonly health: Health;
  readonly load: LoadView;
  readonly acts: Acts;
  readonly connectors: { readonly total: number; readonly byKind: Readonly<Record<string, number>>; readonly failed: readonly FailedConnector[]; readonly waiting: number };
  readonly publications: { readonly total: number; readonly failed: number; readonly waiting: number };
  readonly agents: number;
  readonly people: { readonly total: number; readonly pending: number };
  readonly tokens: { readonly total: number; readonly forever: number; readonly idle: number };
  readonly jobs: { readonly installs: number; readonly failed: number };
  readonly notices: number;
  readonly sprout: { readonly on: boolean; readonly people: number };
  readonly scopes: Readonly<Record<string, number>>;
  readonly workspaces: { readonly total: number; readonly loose: number };
  readonly registries: number;
  readonly budgets: { readonly set: number; readonly unpriced: number };
  readonly governance: Governance;
  /** This week's acts by people, newest first, and how many acts by machines the same week holds. */
  readonly changes: { readonly people: readonly PersonAct[]; readonly machines: number };
}

const WEEK = 7 * 86_400_000;
/** How many of the week's acts by people the map lists. */
const CHANGES_SHOWN = 8;

const one = async (q: Promise<readonly { readonly n: number }[]>): Promise<number> => (await q)[0]?.n ?? 0;

export async function hubFacts(ctx: AppContext, orgId: string, now = new Date()): Promise<HubFacts> {
  const db = ctx.dbRead;
  const week = new Date(now.getTime() - WEEK);
  const [h, load, actsDays, conns, pubs, g] = await Promise.all([health(db), loadView(ctx, orgId, 24), actsByDay(db, orgId, now), orgConnectors(db, orgId), orgPublications(db, orgId), governance(db, orgId, now.getTime())]);
  const [agents, people, pending, tokens, forever, idle, installs, failedJobs, notices, sproutPeople, scopeRows, spaces, loose, registries, unpriced, budgetRows, changes, machines] = await Promise.all([
    one(db.query('select count(*)::int as n from agents where org_id = $1 and revoked_at is null', [orgId])),
    one(db.query('select count(*)::int as n from users where org_id = $1 and disabled_at is null', [orgId])),
    one(db.query('select count(*)::int as n from users where org_id = $1 and disabled_at is null and pending_since is not null', [orgId])),
    one(db.query('select count(*)::int as n from tokens where org_id = $1 and revoked_at is null and (expires_at is null or expires_at > now())', [orgId])),
    one(db.query('select count(*)::int as n from tokens where org_id = $1 and revoked_at is null and expires_at is null', [orgId])),
    one(db.query("select count(*)::int as n from tokens where org_id = $1 and revoked_at is null and (expires_at is null or expires_at > now()) and (last_used_at is null or last_used_at < now() - interval '30 days')", [orgId])),
    one(db.query('select count(*)::int as n from job_installs where org_id = $1', [orgId])),
    one(db.query("select count(*)::int as n from job_history where org_id = $1 and state = 'failed' and updated_at >= $2", [orgId, week])),
    one(db.query('select count(*)::int as n from notifications where org_id = $1 and created_at >= $2', [orgId, week])),
    one(db.query('select count(distinct user_id)::int as n from sprout_conversations where org_id = $1 and updated_at >= $2', [orgId, monthStart(now)])),
    db.query<{ kind: string; n: number }>('select kind, count(*)::int as n from scopes where org_id = $1 group by kind', [orgId]),
    one(db.query('select count(*)::int as n from workspaces where org_id = $1 and disabled_at is null', [orgId])),
    one(db.query("select count(*)::int as n from workspaces where org_id = $1 and disabled_at is null and scope is null and kind <> 'personal'", [orgId])),
    one(db.query('select count(*)::int as n from decision_registries where org_id = $1', [orgId])),
    one(db.query(`select count(*)::int as n from ${acts('$1')} a where a.type = 'ran' and not a.priced and a.at >= $2`, [orgId, monthStart(now)])),
    db.query<{ n: number }>('select (select count(*) from budgets where org_id = $1)::int + (select count(*) from outcome_budgets where org_id = $1)::int + (select count(*) from job_installs where org_id = $1 and budget is not null)::int as n', [orgId]),
    db.query<PersonAct>('select id, who, what, target, at from audit where org_id = $1 and what = any($2::text[]) and at >= $3 order by at desc limit $4', [orgId, [...ADMIN_ACTS], week, CHANGES_SHOWN]),
    one(db.query('select count(*)::int as n from audit where org_id = $1 and not (what = any($2::text[])) and at >= $3', [orgId, [...ADMIN_ACTS], week])),
  ]);
  // The audit keeps ids (`<user> via token <id>`, `workspace:<id>`); a person reads names.
  const ids = (kind: string): string[] => changes.map((r) => new RegExp(`^${kind}:(.+)$`).exec(r.target)?.[1]).filter((x): x is string => !!x);
  const [users, named] = await Promise.all([
    db.query<{ id: string; label: string }>('select id, coalesce(lower(email), display_name, subject) as label from users where id = any($1::text[])', [[...changes.map((r) => r.who.split(' ')[0]!), ...ids('user')]]),
    db.query<{ id: string; name: string; slug: string; off: boolean }>('select id, name, slug, disabled_at is not null as off from workspaces where id = any($1::text[])', [ids('workspace')]),
  ]);
  const user = new Map(users.map((u) => [u.id, u.label]));
  const space = new Map(named.map((w) => [w.id, w]));
  const byPeople = changes.map((r): PersonAct => {
    const m = /^(workspace|user):(.+)$/.exec(r.target);
    const w = m?.[1] === 'workspace' ? space.get(m[2]!) : undefined;
    const target = w?.name ?? (m?.[1] === 'user' ? user.get(m[2]!) : undefined) ?? r.target;
    const undoable = w?.off && (r.what === 'workspace.archive' || r.what === 'workspace.disable');
    return { id: r.id, who: user.get(r.who.split(' ')[0]!) ?? r.who, what: r.what, target, at: r.at, ...(undoable ? { restores: w.slug } : {}) };
  });
  const byKind: Record<string, number> = {};
  for (const c of conns) byKind[c.connector] = (byKind[c.connector] ?? 0) + 1;
  const live = conns.filter((c) => c.workspace_live);
  return {
    at: now,
    health: h,
    load,
    acts: actsDays,
    connectors: {
      total: conns.length,
      byKind,
      failed: live
        .filter((c) => c.last_run?.status === 'failed')
        .map((c) => ({ id: c.id, name: c.name, connector: c.connector, workspace: c.workspace_name, slug: c.workspace_slug, at: c.last_run!.at, error: c.last_run!.error ?? null }))
        .sort((a, b) => a.at.localeCompare(b.at)),
      waiting: live.filter((c) => c.approval === 'pending').length,
    },
    publications: { total: pubs.length, failed: pubs.filter((x) => x.last_run?.status === 'failed').length, waiting: pubs.filter((x) => x.approval === 'pending').length },
    agents,
    people: { total: people, pending },
    tokens: { total: tokens, forever, idle },
    jobs: { installs, failed: failedJobs },
    notices,
    sprout: { on: sproutConfigured(ctx.config), people: sproutPeople },
    scopes: Object.fromEntries(scopeRows.map((r) => [r.kind, r.n])),
    workspaces: { total: spaces, loose },
    registries,
    budgets: { set: budgetRows[0]?.n ?? 0, unpriced },
    governance: g,
    changes: { people: byPeople, machines },
  };
}
