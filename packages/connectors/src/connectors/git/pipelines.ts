/**
 * A pipeline as proof (VAN-3070): whether a commit's pipeline passed
 * `release-damnit verify`. The forge says which pipelines ran for the
 * commit and how they ended; a green one's succeeded jobs are read, release
 * jobs first, for the line verify prints when a landing proof holds, and
 * the line counts only when it names the commit. The answer is verified,
 * running, or refused with why. A verified landing proves every commit it
 * landed: the answer names them, the commit and every commit its history
 * holds that its first parent's does not.
 */
import type { Verify } from '../../batch.ts';
import { HttpError } from '../../connector.ts';
import type { ForgeJob, RepositoryReader } from './forge.ts';

/** The most pipelines one check reads for a commit. */
export const PIPELINES_MAX = 10;

/** The most job logs one check reads; a release job is read first. */
export const LOGS_MAX = 6;

/** The most commits one verified landing names as landed. */
export const LANDED_MAX = 250;

/** How long after a commit landed a check waits for its first pipeline before it says none ran. */
const FIRST_PIPELINE_MS = 24 * 60 * 60 * 1000;

/** What `release-damnit verify` prints when the proof holds. */
export interface VerifyLine {
  /** The commit it verified, as the short hash it prints. */
  readonly commit: string;
  readonly signer: string;
  /** When the landing was signed, as it prints it (`2026-11-29 18:05 UTC`). */
  readonly signed: string;
  /** The check the proof says passed. */
  readonly check: string;
  readonly tree: string;
}

const LINE = /release-damnit verify: ([0-9a-f]{7,64}) landed by (.+?) at (\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC): "((?:[^"\\]|\\.)*)" passed on tree ([0-9a-f]{7,64})/;

// Colour codes and GitLab's section markers sit inside log lines.
const ANSI = /\x1b\[[0-9;]*[A-Za-z]|\x1b\][^\x07]*\x07/g;

/** Every verify line in a log, in order. */
export function verifyLines(log: string): VerifyLine[] {
  const out: VerifyLine[] = [];
  for (const raw of log.split('\n')) {
    const m = LINE.exec(raw.replace(ANSI, ''));
    if (m) out.push({ commit: m[1]!, signer: m[2]!, signed: m[3]!, check: m[4]!.replace(/\\(.)/g, '$1'), tree: m[5]! });
  }
  return out;
}

/** The verify line of a log that names this commit. */
export const verifiedIn = (log: string, sha: string): VerifyLine | undefined => verifyLines(log).find((l) => sha.startsWith(l.commit));

const RELEASE_JOB = /release|version|verify|publish|deploy/i;

/** A pipeline's succeeded jobs, release jobs first. */
export const jobsToRead = (jobs: readonly ForgeJob[]): ForgeJob[] => jobs.filter((j) => j.state === 'passed').sort((a, b) => Number(RELEASE_JOB.test(b.name)) - Number(RELEASE_JOB.test(a.name)));

/** A forge that will not show pipelines or logs to this connector's sign-in. */
export const hidden = (err: unknown): boolean => err instanceof HttpError && [401, 403, 404, 410].includes(err.status);

export const HIDDEN = 'the forge would not show its pipelines or logs to the connector: a GitHub App needs actions read, a GitLab token read_api, an Azure DevOps token Build (Read)';

/** Whether the commit's pipeline passed release-damnit verify, from the forge alone. */
export async function pipelineVerdict(reader: Pick<RepositoryReader, 'pipelines' | 'jobs' | 'log' | 'landed'>, sha: string, landed: string, now: Date): Promise<Verify> {
  const short = sha.slice(0, 8);
  try {
    const pipelines = await reader.pipelines(sha, PIPELINES_MAX);
    if (!pipelines.length) return now.getTime() - new Date(landed).getTime() < FIRST_PIPELINE_MS ? { state: 'running' } : { state: 'refused', refused: `no pipeline ran for commit ${short}` };
    let read = 0;
    for (const p of pipelines.filter((x) => x.state === 'passed')) {
      for (const job of jobsToRead(await reader.jobs(p.id))) {
        if (read >= LOGS_MAX) break;
        read++;
        const line = verifiedIn(await reader.log(job.id), sha);
        if (line) return { state: 'verified', pipeline: p.id, at: new Date(p.at ?? now).toISOString(), check: line.check.slice(0, 300), ...(await landedBy(reader, sha)) };
      }
    }
    const running = pipelines.find((x) => x.state === 'running');
    if (running) return { state: 'running', pipeline: running.id };
    if (pipelines.some((x) => x.state === 'passed')) return { state: 'refused', refused: `no succeeded job of a green pipeline printed a release-damnit verify line for commit ${short}${read >= LOGS_MAX ? ` in the ${LOGS_MAX} logs read` : ''}` };
    const failed = pipelines.find((x) => x.state === 'failed');
    return { state: 'refused', refused: failed ? `pipeline ${failed.id} for commit ${short} failed` : `no pipeline for commit ${short} finished: each was cancelled, skipped, or left manual` };
  } catch (err) {
    if (hidden(err)) return { state: 'refused', refused: HIDDEN };
    throw err;
  }
}

/** The commits the verified landing brought to its branch, when the forge shows them. */
async function landedBy(reader: Pick<RepositoryReader, 'landed'>, sha: string): Promise<{ landed?: string[] }> {
  try {
    const landed = await reader.landed(sha, LANDED_MAX);
    return landed.length ? { landed } : {};
  } catch (err) {
    if (hidden(err)) return {};
    throw err;
  }
}
