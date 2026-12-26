/**
 * Where a commit an item waits on stands: whether it landed, the first
 * release that carries it, and how its pipeline goes. The run only reports
 * it; the hub says what ends the wait. A commit that landed as another one
 * (a squash, a rebase) is followed there. A commit that ran no pipeline of
 * its own, one a merge brought in, is judged by the first pipeline on the
 * branch that carries it. A release may come from a later one still, so the
 * newest pipeline that carries it is read too.
 */
import type { Ship } from '../../batch.ts';
import { HttpError } from '../../connector.ts';
import type { ForgeCommit, ForgePipeline, RepositoryReader } from './forge.ts';
import { HIDDEN, hidden, PIPELINES_MAX } from './pipelines.ts';
import type { Shipped } from './releases.ts';

/** The most commits looked at, from either end, for a pipeline that carries the one asked about. */
const NEAR_MAX = 10;

/** The most failed jobs a wait's end names. */
const JOBS_MAX = 3;

export interface ShipRead {
  readonly repository: string;
  /** The branch the repository lands on. */
  readonly branch: string;
  /** The branch's commits the run read, oldest first. */
  readonly order: readonly string[];
  /** Whether the repository cuts releases at all. */
  readonly releases: boolean;
  /** The first release that carries a commit of the branch. */
  readonly release: (landed: { sha: string; at: string }) => Promise<Shipped | undefined>;
  readonly now: Date;
}

type Read = Pick<RepositoryReader, 'commit' | 'contains' | 'pulls' | 'pipelines' | 'jobs' | 'isAncestor'>;

/** Several pipelines that ran for one commit, as one: the newest of each name, running until every one ended, failed when one failed. */
export function together(pipelines: readonly ForgePipeline[]): ForgePipeline | undefined {
  const newest = new Map<string, ForgePipeline>();
  for (const p of pipelines) if (!newest.has(p.name ?? '')) newest.set(p.name ?? '', p);
  const all = [...newest.values()];
  return (
    all.find((p) => p.state === 'running' || p.how === 'waits') ??
    all.find((p) => p.state === 'failed') ??
    all.find((p) => p.state === 'other' && p.how !== 'skipped') ??
    all.filter((p) => p.state === 'passed').sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))[0]
  );
}

const STATE = (p: ForgePipeline): NonNullable<Ship['pipeline']>['state'] => (p.state === 'other' ? (p.how === 'waits' ? 'running' : 'cancelled') : p.state);

/** Reads where one commit stands, from the forge alone. */
export async function readShip(reader: Read, sha: string, c: ShipRead): Promise<Ship> {
  let d: ForgeCommit;
  try {
    d = await reader.commit(sha);
  } catch (err) {
    if (err instanceof HttpError && (err.status === 404 || err.status === 422)) return { sha, refused: `${c.repository} has no commit ${sha.slice(0, 12)}; push it first` };
    throw err;
  }
  const landed = await landedAs(reader, d, c);
  if (landed === 'closed') return { sha, refused: `the request that held commit ${sha.slice(0, 8)} was closed and never merged` };
  const out: Ship = { sha, ...(landed ? { landed } : {}), ...(c.releases ? { releases: true } : {}) };
  const release = landed && c.releases ? await c.release(landed) : undefined;
  if (release) out.release = release;
  try {
    const own = await reader.pipelines(d.sha, PIPELINES_MAX);
    const from = landed ? c.order.indexOf(landed.sha) : -1;
    const after = landed ? (from < 0 ? [landed.sha] : c.order.slice(from)) : [];
    const first = own.length ? own : await near(reader, landed?.sha, after);
    const p = together(first);
    if (p) out.pipeline = await said(reader, p);
    // A release already there needs no pipeline to bring it.
    const last = release ? undefined : together(await near(reader, landed?.sha, after.toReversed()));
    if (last && last.id !== p?.id) out.newest = await said(reader, last);
  } catch (err) {
    if (!hidden(err)) throw err;
    out.hidden = HIDDEN;
  }
  return out;
}

/** The commit as it landed on the branch: itself, or the one its request was merged as; `closed` when its request was closed and none is open. */
async function landedAs(reader: Read, d: ForgeCommit, c: ShipRead): Promise<{ sha: string; at: string } | 'closed' | undefined> {
  const at = (x: ForgeCommit): string => new Date(x.at ?? c.now).toISOString();
  if (await reader.contains(c.branch, d.sha)) return { sha: d.sha, at: at(d) };
  const pulls = await reader.pulls(d.sha);
  for (const p of pulls) if (p.landed && p.landed !== d.sha && (await reader.contains(c.branch, p.landed))) return { sha: p.landed, at: at(await reader.commit(p.landed)) };
  return pulls.length && pulls.every((p) => p.closed) ? 'closed' : undefined;
}

/** The pipelines of the first of these commits that has any and carries the landed one. */
async function near(reader: Read, landed: string | undefined, commits: readonly string[]): Promise<ForgePipeline[]> {
  if (!landed) return [];
  for (const sha of commits.slice(0, NEAR_MAX)) {
    const ran = await reader.pipelines(sha, PIPELINES_MAX);
    if (ran.length && together(ran) && (sha === landed || (await reader.isAncestor(landed, sha)))) return ran;
  }
  return [];
}

/** One pipeline as the batch says it; a failed one names the jobs that failed. */
async function said(reader: Read, p: ForgePipeline): Promise<NonNullable<Ship['pipeline']>> {
  const state = STATE(p);
  const failed = state === 'failed' ? (await reader.jobs(p.id)).filter((j) => j.state === 'failed').map((j) => j.name.slice(0, 100)) : [];
  return { id: p.id, state, ...(p.at ? { at: new Date(p.at).toISOString() } : {}), ...(p.name ? { name: p.name.slice(0, 100) } : {}), ...(p.url ? { url: p.url } : {}), ...(p.how === 'waits' ? { held: true } : {}), ...(failed.length ? { failed: failed.slice(0, JOBS_MAX) } : {}) };
}
