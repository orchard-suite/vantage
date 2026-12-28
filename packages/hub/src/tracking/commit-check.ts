/**
 * A commit a person names as an item's proof (VAN-3037). The hub never
 * trusts the name, and it holds no forge credential: it asks the git
 * connector that reads the repository to check the commit on its next
 * run, and queues that run now when the hub schedules it. The run reports
 * the commit on its branch with the landing time the forge gives, and the
 * hub links it then, in the form a trailer's link takes, so it puts the
 * item under way and never ships it alone. Until a release carries it,
 * the connector checks it again on each run, so its release is linked as
 * proof when it comes (VAN-3057). A commit the run cannot find,
 * or finds off the branch, comes back as a note on the item. A commit
 * named as a pipeline (VAN-3070) is checked the same way, and the run also
 * reads whether its pipeline passed release-damnit verify: verified, it is
 * linked as proof; while the pipeline runs, it is asked again on each run;
 * otherwise a note says why. A verified landing proves every commit it
 * landed: each is kept in `verified_landings`, and the items whose proof
 * holds one are worked out again, so the check passes them too.
 *
 * A run reads only the newest commits of a branch. A commit a trailer
 * linked that leaves that window before a release carries it would never
 * be asked about again, and its item would wait on proof for good. So the
 * hub asks about it itself, the same way, until a release carries it: no
 * person is asked to look.
 */
import type { Changes } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { orgSources, type SourceRow } from '../sources/repo.ts';
import { queueConnectorRun, runRefusal } from '../sources/runs.ts';
import type { Found } from './access.ts';
import { proveItems, type HubNote } from './commits.ts';
import { parseVerifiedTarget, type CommitProof } from './commit-target.ts';
import { reworkCommits } from './rework-passes.ts';

/** A commit as a person names it: the repository as host/owner/name and a hash, with no time; `pipeline` when it is named as a pipeline (VAN-3070). */
export interface NamedCommit {
  readonly repository: string;
  readonly sha: string;
  readonly pipeline: boolean;
}

/** The commit a target names by hand, `commit:` or `pipeline:`, or undefined when it is not one. */
export function namedCommit(target: string): NamedCommit | undefined {
  const m = /^(commit|pipeline):([^@\s]+\/[^@\s]+)@([0-9a-fA-F]{7,64})$/.exec(target.trim());
  return m ? { repository: m[2]!, sha: m[3]!.toLowerCase(), pipeline: m[1] === 'pipeline' } : undefined;
}

/** The git connector of the organization that reads the repository: an enabled one first. */
async function readerOf(ctx: AppContext, orgId: string, repository: string): Promise<SourceRow | undefined> {
  const rows = await orgSources(ctx.db, orgId);
  return rows.find((s) => {
    const kind = ctx.connectors.get(s.connector);
    if (!kind?.readsRepository) return false;
    const parsed = kind.configSchema.safeParse(s.config);
    return parsed.success && kind.readsRepository(parsed.data, repository);
  });
}

/** Asks the connector that reads the commit's repository to check it for the item; answers the one line the write gives. */
export async function askCommitCheck(ctx: AppContext, p: Principal, f: Found, c: NamedCommit): Promise<{ status: 'done' | 'unchanged'; line: string; key: string }> {
  const key = f.item.key;
  const short = `${c.repository}@${c.sha.slice(0, 8)}`;
  const what = c.pipeline ? `the pipeline of commit ${short}` : `commit ${short}`;
  const has = (t: string): boolean => {
    if (!c.pipeline) return t.startsWith(`commit:${c.repository}@${c.sha}`);
    const v = parseVerifiedTarget(t);
    return v !== undefined && v.repository === c.repository && v.sha.startsWith(c.sha);
  };
  if (f.item.links.some((l) => l.rel === 'proof' && has(l.target))) return { status: 'unchanged', line: `unchanged: ${key} already has ${what} as proof`, key };
  const source = await readerOf(ctx, p.orgId, c.repository);
  if (!source) throw badRequest(`no git connector reads ${c.repository}, so nothing can check commit ${c.sha.slice(0, 8)}; connect it first (a git connector whose repositories name it), then name the commit again`);
  await ctx.db.query('insert into commit_checks (item_id, org_id, source_id, repository, sha, asked_by, pipeline) values ($1, $2, $3, $4, $5, $6, $7) on conflict (item_id, repository, sha) do update set pipeline = commit_checks.pipeline or excluded.pipeline', [f.item.id, p.orgId, source.id, c.repository, c.sha, p.userId, c.pipeline]);
  const queued = await runRefusal(source, ctx) === undefined ? await queueConnectorRun(ctx, source, { trigger: 'manual', who: p.userId }) : undefined;
  ctx.log.info('commit.check.asked', { item: key, repository: c.repository, sha: c.sha, pipeline: c.pipeline, connectorId: source.id, queued: queued !== undefined });
  const then = c.pipeline
    ? `on its branch and verified by release-damnit in a green pipeline, it is linked as proof, it is asked again while the pipeline runs, and otherwise a note on ${key} says why`
    : `on its branch, it is linked as proof with the time it landed, and otherwise a note on ${key} says why`;
  return { status: 'done', line: `${key}: connector ${source.slug} checks ${what} on its ${queued ? 'run, queued now' : 'next run'}; ${then}`, key };
}

/** The commits a connector is asked to check, as host/owner/name@sha, and those of them named as a pipeline. */
export async function checksFor(db: Db, sourceId: string): Promise<{ commits: string[]; verify: string[] }> {
  // What a person named is asked first; a commit the forge no longer holds on its branch is never asked about again.
  const rows = await db.query<{ repository: string; sha: string; pipeline: boolean }>('select repository, sha, bool_or(pipeline) as pipeline from commit_checks where source_id = $1 and refused_at is null group by 1, 2 order by bool_or(asked_by is not null) desc, 1, 2 limit 200', [sourceId]);
  const named = (r: { repository: string; sha: string }): string => `${r.repository}@${r.sha}`;
  return { commits: rows.map(named), verify: rows.filter((r) => r.pipeline).map(named) };
}

/** Links each commit a run checked to the items that named it, notes each refusal, and clears what the run answered. */
export async function settleChecks(ctx: AppContext, source: SourceRow, changes: readonly Changes[]): Promise<{ linked: string[]; refused: number }> {
  const proofs = new Map<string, CommitProof[]>();
  const notes: HubNote[] = [];
  const answered: { repository: string; sha: string; release: boolean; running: boolean; piped: boolean; gone: boolean }[] = [];
  const asker = async (id: string | null): Promise<string> => {
    const who = id ? (await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [id]))?.email : null;
    return who ? `, named by ${who},` : '';
  };
  for (const c of changes) {
    for (const k of c.checked ?? []) {
      const asked = await ctx.db.query<{ item_id: string; asked_by: string | null; pipeline: boolean }>('select item_id, asked_by, pipeline from commit_checks where source_id = $1 and repository = $2 and sha = $3 and refused_at is null', [source.id, c.repository, k.sha]);
      if (!asked.length) continue;
      const landed = !!(k.full && k.at && !k.refused);
      answered.push({ repository: c.repository, sha: k.sha, release: landed && !k.release, running: landed && k.verify?.state === 'running', piped: k.verify !== undefined && k.verify.state !== 'running', gone: !landed });
      for (const a of asked) {
        const short = `${c.repository}@${k.sha.slice(0, 8)}`;
        if (!landed) {
          // A commit the hub asked about itself is linked already: the item is told once that no release will be found for it.
          const why = k.refused ?? 'the connector did not say when it landed';
          notes.push({ itemId: a.item_id, text: a.asked_by === null ? `Commit ${short} is proof here, and no release will be found for it: ${why}.` : `Commit ${short}${await asker(a.asked_by)} is not linked as proof: ${why}.` });
          continue;
        }
        const v = a.pipeline ? k.verify : undefined;
        const verified = v?.state === 'verified' && v.pipeline && v.at ? { pipeline: v.pipeline, at: v.at } : undefined;
        proofs.set(a.item_id, [...(proofs.get(a.item_id) ?? []), { repository: c.repository, sha: k.full!, at: k.at!, release: k.release, branches: k.branches, deployed: k.deployed, tested: k.tested, verified }]);
        if (a.pipeline && v?.state === 'refused') notes.push({ itemId: a.item_id, text: `The pipeline of commit ${short}${await asker(a.asked_by)} is not linked as proof: ${v.refused ?? 'the connector did not say why'}.` });
      }
    }
  }
  if (!answered.length) return { linked: [], refused: 0 };
  const out = await proveItems(ctx, source.org_id, proofs, notes);
  for (const c of changes) for (const k of c.checked ?? []) if (k.full && k.verify?.state === 'verified') await keepLanding(ctx, source.org_id, c.repository, k.full, k.verify);
  for (const a of answered) {
    // A pipeline still running is asked about again on each run (VAN-3070); once it has an answer, its pipeline is not read again.
    if (a.piped && !a.running) await ctx.db.query('update commit_checks set pipeline = false where source_id = $1 and repository = $2 and sha = $3', [source.id, a.repository, a.sha]);
    // A commit on the branch that no release carries yet is asked about again on each run, until one does (VAN-3057).
    if (a.release || a.running) continue;
    // One the hub asked about itself and the forge no longer holds stays, marked, so it is never asked about again.
    if (a.gone) await ctx.db.query('update commit_checks set refused_at = now() where source_id = $1 and repository = $2 and sha = $3 and asked_by is null', [source.id, a.repository, a.sha]);
    await ctx.db.query('delete from commit_checks where source_id = $1 and repository = $2 and sha = $3 and refused_at is null', [source.id, a.repository, a.sha]);
  }
  return { linked: out.linked, refused: notes.length };
}

/**
 * Asks the connector to check each commit an item holds as proof, with no
 * release, that this run's history no longer reaches (VAN-3057). Only
 * where the run read a release on the branch: a repository that cuts none
 * has none to find. An item that is dropped, or already proven, asks
 * nothing. Answers how many commits it asked about.
 */
export async function askAgain(ctx: AppContext, source: SourceRow, changes: readonly Changes[]): Promise<number> {
  let asked = 0;
  for (const c of changes) {
    if (!c.releases) continue;
    const rows = await ctx.db.query<{ sha: string }>(
      `insert into commit_checks (item_id, org_id, source_id, repository, sha)
       select l.item_id, $1, $2, $3, m[2]
         from item_links l join items i on i.id = l.item_id
        cross join lateral regexp_match(l.target, '^commit:(.+)@([0-9a-f]+)@[^@]+$') as m
        where i.org_id = $1 and l.rel = 'proof' and starts_with(l.target, $5) and m[1] = $3 and m[2] <> all($4::text[])
          and i.class <> 'parked' and not (i.class = 'done' and i.grade = 'proven')
          and not exists (select 1 from item_links r where r.item_id = l.item_id and r.rel = 'proof' and starts_with(r.target, 'release:' || $3 || '@') and r.target like '%@' || m[2])
          and not exists (select 1 from commit_checks k where k.item_id = l.item_id and k.repository = $3 and starts_with(m[2], k.sha))
       on conflict (item_id, repository, sha) do nothing returning sha`,
      [source.org_id, source.id, c.repository, c.commits.map((x) => x.sha), `commit:${c.repository}@`],
    );
    asked += rows.length;
  }
  return asked;
}

/**
 * Keeps each commit a verified landing brought to its branch, the landing
 * itself too, and works out again every item whose proof holds one of
 * them, so the check passes it on the landing's pipeline.
 */
async function keepLanding(ctx: AppContext, orgId: string, repository: string, landing: string, v: NonNullable<Changes['checked']>[number]['verify']): Promise<void> {
  if (!v?.pipeline || !v.at) return;
  const shas = [...new Set([landing, ...(v.landed ?? [])])];
  await ctx.db.query(
    'insert into verified_landings (org_id, repository, sha, landing, pipeline, at) select $1, $2, s, $3, $4, $5 from unnest($6::text[]) as s on conflict (org_id, repository, sha) do nothing',
    [orgId, repository, landing, v.pipeline, v.at, shas],
  );
  const moved = await reworkCommits(ctx, orgId, repository, shas);
  ctx.log.info('commit.landing.verified', { repository, landing, pipeline: v.pipeline, landed: shas.length, moved: moved.length });
}
