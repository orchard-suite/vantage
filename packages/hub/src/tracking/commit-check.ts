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
 * or finds off the branch, comes back as a note on the item.
 */
import type { Changes } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import type { SourceRow } from '../sources/repo.ts';
import { queueConnectorRun, runRefusal } from '../sources/runs.ts';
import type { Found } from './access.ts';
import { proveItems, type HubNote } from './commits.ts';
import type { CommitProof } from './commit-target.ts';

/** A commit as a person names it: the repository as host/owner/name and a hash, with no time. */
export interface NamedCommit {
  readonly repository: string;
  readonly sha: string;
}

/** The commit a target names by hand, or undefined when it is not one. */
export function namedCommit(target: string): NamedCommit | undefined {
  const m = /^commit:([^@\s]+\/[^@\s]+)@([0-9a-fA-F]{7,64})$/.exec(target.trim());
  return m ? { repository: m[1]!, sha: m[2]!.toLowerCase() } : undefined;
}

/** The git connector of the organization that reads the repository: an enabled one first. */
async function readerOf(ctx: AppContext, orgId: string, repository: string): Promise<SourceRow | undefined> {
  const rows = await ctx.db.query<SourceRow>('select * from sources where org_id = $1 order by enabled desc, created_at', [orgId]);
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
  if (f.item.links.some((l) => l.rel === 'proof' && l.target.startsWith(`commit:${c.repository}@${c.sha}`))) return { status: 'unchanged', line: `unchanged: ${key} already has commit ${short} as proof`, key };
  const source = await readerOf(ctx, p.orgId, c.repository);
  if (!source) throw badRequest(`no git connector reads ${c.repository}, so nothing can check commit ${c.sha.slice(0, 8)}; connect it first (a git connector whose repositories name it), then name the commit again`);
  await ctx.db.query('insert into commit_checks (item_id, org_id, source_id, repository, sha, asked_by) values ($1, $2, $3, $4, $5, $6) on conflict do nothing', [f.item.id, p.orgId, source.id, c.repository, c.sha, p.userId]);
  const queued = runRefusal(source, ctx) === undefined ? await queueConnectorRun(ctx, source, { trigger: 'manual', who: p.userId }) : undefined;
  ctx.log.info('commit.check.asked', { item: key, repository: c.repository, sha: c.sha, connectorId: source.id, queued: queued !== undefined });
  return { status: 'done', line: `${key}: connector ${source.slug} checks commit ${short} on its ${queued ? 'run, queued now' : 'next run'}; on its branch, it is linked as proof with the time it landed, and otherwise a note on ${key} says why`, key };
}

/** The commits a connector is asked to check, as host/owner/name@sha. */
export async function checksFor(db: Db, sourceId: string): Promise<string[]> {
  const rows = await db.query<{ repository: string; sha: string }>('select distinct repository, sha from commit_checks where source_id = $1 order by 1, 2 limit 200', [sourceId]);
  return rows.map((r) => `${r.repository}@${r.sha}`);
}

/** Links each commit a run checked to the items that named it, notes each refusal, and clears what the run answered. */
export async function settleChecks(ctx: AppContext, source: SourceRow, changes: readonly Changes[]): Promise<{ linked: string[]; refused: number }> {
  const proofs = new Map<string, CommitProof[]>();
  const notes: HubNote[] = [];
  const answered: { repository: string; sha: string; waiting: boolean }[] = [];
  for (const c of changes) {
    for (const k of c.checked ?? []) {
      const asked = await ctx.db.query<{ item_id: string; asked_by: string | null }>('select item_id, asked_by from commit_checks where source_id = $1 and repository = $2 and sha = $3', [source.id, c.repository, k.sha]);
      if (!asked.length) continue;
      answered.push({ repository: c.repository, sha: k.sha, waiting: !!(k.full && k.at && !k.refused && !k.release) });
      for (const a of asked) {
        if (k.full && k.at && !k.refused) proofs.set(a.item_id, [...(proofs.get(a.item_id) ?? []), { repository: c.repository, sha: k.full, at: k.at, release: k.release, branches: k.branches, deployed: k.deployed }]);
        else {
          const who = a.asked_by ? (await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [a.asked_by]))?.email : null;
          notes.push({ itemId: a.item_id, text: `Commit ${c.repository}@${k.sha.slice(0, 8)}${who ? `, named by ${who},` : ''} is not linked as proof: ${k.refused ?? 'the connector did not say when it landed'}.` });
        }
      }
    }
  }
  if (!answered.length) return { linked: [], refused: 0 };
  const out = await proveItems(ctx, source.org_id, proofs, notes);
  // A commit on the branch that no release carries yet is asked about again on each run, until one does (VAN-3057).
  for (const a of answered.filter((x) => !x.waiting)) await ctx.db.query('delete from commit_checks where source_id = $1 and repository = $2 and sha = $3', [source.id, a.repository, a.sha]);
  return { linked: out.linked, refused: notes.length };
}
