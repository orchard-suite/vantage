/**
 * Deployments as delivery evidence (VAN-3059). A catalog connector reports
 * the deployments its catalog recorded, and the hub keeps them per source.
 * Nothing in a pipeline calls the hub. The git connector that reads a
 * repository is served the branches and environments the organization's
 * kinds name as evidence, and the deployments of its repositories to those
 * tiers (VAN-3171), each served as its tier, and answers which deployment
 * first carried each commit. A deployment's tier is the one its source's
 * binding mapped it to, else its environment's own name; a
 * deployment that is new to the hub queues that connector's run, so the
 * evidence is read at once, never on the next schedule.
 */
import type { Connector, Delivery, Deployment } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { orgSources, type SourceRow } from '../sources/repo.ts';
import { queueConnectorRun, runRefusal } from '../sources/runs.ts';
import type { KindDef } from './kinds.ts';
import { itemTransaction } from './feed.ts';
import type { Appended } from './notify-items.ts';
import { rework, tellReworked } from './worked.ts';

/** The newest deployments served per repository and tier. */
const SERVED_PER_TIER = 100;

/** Keeps a run's deployments, failed ones too; answers the repositories with a succeeded one the hub had not kept, and those with a failed one. */
export async function keepDeployments(db: Db, source: SourceRow, deployments: readonly Deployment[]): Promise<{ fresh: string[]; failed: string[] }> {
  const fresh = new Set<string>();
  const failed = new Set<string>();
  for (const d of deployments) {
    const rows = await db.query<{ inserted: boolean }>(
      'insert into deployments (org_id, source_id, id, repository, environment, tier, sha, at, url, status, approvals) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (org_id, source_id, id) do update set repository = excluded.repository, environment = excluded.environment, tier = excluded.tier, sha = excluded.sha, at = excluded.at, url = excluded.url, status = excluded.status, approvals = excluded.approvals returning (xmax = 0) as inserted',
      [source.org_id, source.id, d.id, d.repository, d.environment.toLowerCase(), d.tier ?? null, d.sha, d.at, d.url ?? null, d.status, d.approvals?.length ? JSON.stringify(d.approvals) : null],
    );
    if (rows[0]?.inserted && d.status === 'succeeded') fresh.add(d.repository);
    if (rows[0]?.inserted && d.status === 'failed') failed.add(d.repository);
  }
  return { fresh: [...fresh], failed: [...failed] };
}

/** The most items one batch of failed deployments works out again. */
const FAILED_ITEMS_MAX = 500;

/** Works out again the work under way with commits in repositories a deployment just failed in, so a failure on a stage's evidence sends it back now (VAN-3064). */
export async function reworkFailed(ctx: AppContext, orgId: string, repositories: readonly string[]): Promise<string[]> {
  if (!repositories.length) return [];
  const told: Appended[] = [];
  const moved = await itemTransaction(ctx.db, async (tx) => {
    const ids = await tx.query<{ id: string }>("select distinct i.id from items i join item_links l on l.item_id = i.id where i.org_id = $1 and i.class = 'in-progress' and l.rel = 'proof' and l.target like any($2::text[]) limit $3", [orgId, repositories.map((r) => `commit:${r.replace(/[\\%_]/g, (c) => `\\${c}`)}@%`), FAILED_ITEMS_MAX]);
    return ids.length ? rework(tx, orgId, ids.map((r) => r.id), told) : [];
  });
  await tellReworked(ctx, told);
  return moved;
}

/** The branch globs, tiers, and pipeline globs the organization's kinds name as evidence. */
export async function namedEvidence(db: Db, orgId: string): Promise<{ branches: string[]; environments: string[]; tests: string[] }> {
  const kinds = await db.query<{ definition: KindDef }>('select definition from item_kinds where org_id = $1', [orgId]);
  const branches = new Set<string>();
  const environments = new Set<string>();
  const tests = new Set<string>();
  for (const k of kinds) {
    for (const s of k.definition.states) {
      for (const e of s.evidence ?? []) {
        if (e.branch !== undefined) branches.add(e.branch);
        if (e.deployment !== undefined) environments.add(e.deployment.toLowerCase());
        if (e.test !== undefined) tests.add(e.test);
      }
    }
  }
  return { branches: [...branches].sort(), environments: [...environments].sort(), tests: [...tests].sort() };
}

/** What a code reader is served: the evidence the kinds name, the deployments of the repositories it reads to those tiers, each as its tier, and the pipelines whose tests the forge reads. */
export async function deliveryFor(db: Db, source: SourceRow, reads: (repository: string) => boolean): Promise<Delivery | undefined> {
  const named = await namedEvidence(db, source.org_id);
  // Every code a key carries or carried (VAN-3144), so a code reader spends nothing on a key that names no item (a record's citation, SHA-256), and a commit that names a key an item gave up still finds it.
  const kinds = (await db.query<{ code: string }>('select code from key_codes where org_id = $1 order by code', [source.org_id])).map((r) => r.code);
  if (!kinds.length && !named.branches.length && !named.environments.length && !named.tests.length) return undefined;
  const rows = named.environments.length
    ? await db.query<{ repository: string; environment: string; sha: string; at: Date }>(
        "select repository, tier as environment, sha, at from (select repository, coalesce(tier, environment) as tier, sha, at, row_number() over (partition by repository, coalesce(tier, environment) order by at desc) as n from deployments where org_id = $1 and coalesce(tier, environment) = any($2::text[]) and status = 'succeeded') d where n <= $3 order by repository, tier, at",
        [source.org_id, named.environments, SERVED_PER_TIER],
      )
    : [];
  const deployments = rows.filter((r) => reads(r.repository)).map((r) => ({ repository: r.repository, environment: r.environment, sha: r.sha, at: new Date(r.at).toISOString() }));
  return { branches: named.branches, environments: named.environments, deployments, tests: named.tests.slice(0, 50), kinds: kinds.slice(0, 500) };
}

/** Queues a run of each code reader that reads a repository with a deployment new to the hub, so its evidence is read now. */
export async function readNewDeployments(ctx: AppContext, orgId: string, repositories: readonly string[]): Promise<number> {
  if (!repositories.length) return 0;
  let queued = 0;
  const sources = (await orgSources(ctx.db, orgId)).filter((s) => s.enabled);
  for (const s of sources) {
    const kind: Connector<unknown> | undefined = ctx.connectors.get(s.connector);
    if (!kind?.withDelivery || !kind.readsRepository) continue;
    const parsed = kind.configSchema.safeParse(s.config);
    if (!parsed.success || !repositories.some((r) => kind.readsRepository!(parsed.data, r))) continue;
    if (await runRefusal(s, ctx) === undefined && (await queueConnectorRun(ctx, s, { trigger: 'manual', who: 'hub' }))) queued++;
  }
  return queued;
}
