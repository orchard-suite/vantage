import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { HttpError } from '../../connector.ts';
import type { ForgeJob, ForgePipeline, RepositoryReader } from './forge.ts';
import { LOGS_MAX, pipelineVerdict, verifiedIn, verifyLines } from './pipelines.ts';

const dir = `${import.meta.dir}/fixtures`;
const C0 = `c0c0c0c0c${'0'.repeat(31)}`;
const NOW = new Date('2026-11-29T20:00:00Z');

type Reader = Pick<RepositoryReader, 'pipelines' | 'jobs' | 'log' | 'landed'>;

/** A forge with these pipelines, each pipeline's jobs, and each job's log; it records what was read. */
function reader(pipelines: ForgePipeline[], jobs: Record<string, ForgeJob[]>, logs: Record<string, string>): Reader & { read: string[] } {
  const read: string[] = [];
  return {
    read,
    pipelines: async () => pipelines,
    landed: async (sha) => [sha],
    jobs: async (p) => jobs[p] ?? [],
    log: async (j) => {
      read.push(j);
      return logs[j] ?? '';
    },
  };
}

const LINE = (sha: string) => `release-damnit verify: ${sha.slice(0, 9)} landed by lander@example.com at 2026-11-29 18:00 UTC: "make check" passed on tree 1a2b3c4d5`;

test('the release proof line is read from a GitHub log or a GitLab trace, never from an echoed command or a refusal', () => {
  // is read from a GitHub log, behind its timestamps, with the check unquoted, and only the line that names the commit counts
  {
    const log = readFileSync(`${dir}/github-job-log.txt`, 'utf8');
    expect(verifyLines(log)).toEqual([{ commit: 'c0c0c0c0c', signer: 'lander@example.com', signed: '2026-11-29 18:00 UTC', check: 'make check "evals"', tree: '1a2b3c4d5' }]);
    expect(verifiedIn(log, C0)?.check).toBe('make check "evals"');
    // The machine commit above it is named in a line that says it sits on the landed one; that line proves nothing.
    expect(verifiedIn(log, `d0d0d0d0d${'0'.repeat(31)}`)).toBeUndefined();
  }
  // is read from a GitLab trace through its colour codes and section markers
  {
    const log = readFileSync(`${dir}/gitlab-job-trace.txt`, 'utf8');
    expect(verifiedIn(log, `e0e0e0e0e${'1'.repeat(31)}`)).toMatchObject({ commit: 'e0e0e0e0e', check: 'make check' });
  }
  // is not the command a log echoes, nor a refusal
  {
    expect(verifyLines('$ release-damnit verify --allowed-signers ./signers\nrelease-damnit verify: no landing proof on c0c0c0c0c (feat: x)')).toEqual([]);
  }
});

test('a release is verified only by a green pipeline whose job printed the line, read first, within the log budget, and refused with why otherwise', async () => {
  // a green pipeline whose release job printed the line is verified, at the time it finished; the release job is read first
  {
    const r = reader([{ id: '77', state: 'passed', at: '2026-11-29T18:06:00Z' }], { '77': [{ id: 't', name: 'test', state: 'passed' }, { id: 'v', name: 'version', state: 'passed' }, { id: 'x', name: 'lint', state: 'failed' }] }, { v: LINE(C0) });
    expect(await pipelineVerdict(r, C0, '2026-11-29T18:00:00Z', NOW)).toEqual({ state: 'verified', pipeline: '77', at: '2026-11-29T18:06:00.000Z', check: 'make check', landed: [C0] });
    expect(r.read).toEqual(['v']);
  }
  // a pipeline still running is running, and so is a commit with no pipeline yet on its landing day
  {
    expect(await pipelineVerdict(reader([{ id: '8', state: 'running' }], {}, {}), C0, '2026-11-29T18:00:00Z', NOW)).toEqual({ state: 'running', pipeline: '8' });
    expect(await pipelineVerdict(reader([], {}, {}), C0, '2026-11-29T18:00:00Z', NOW)).toEqual({ state: 'running' });
    expect(await pipelineVerdict(reader([], {}, {}), C0, '2026-11-20T18:00:00Z', NOW)).toEqual({ state: 'refused', refused: 'no pipeline ran for commit c0c0c0c0' });
  }
  // a green pipeline that never ran verify, a failed one, and a cancelled one are refused, each saying why
  {
    const green = reader([{ id: '9', state: 'passed', at: '2026-11-29T18:06:00Z' }], { '9': [{ id: 'b', name: 'build', state: 'passed' }] }, { b: 'built' });
    expect(await pipelineVerdict(green, C0, '2026-11-29T18:00:00Z', NOW)).toEqual({ state: 'refused', refused: 'no succeeded job of a green pipeline printed a release-damnit verify line for commit c0c0c0c0' });
    expect(await pipelineVerdict(reader([{ id: '10', state: 'failed', at: '2026-11-29T18:06:00Z' }], {}, {}), C0, '2026-11-29T18:00:00Z', NOW)).toEqual({ state: 'refused', refused: 'pipeline 10 for commit c0c0c0c0 failed' });
    expect((await pipelineVerdict(reader([{ id: '11', state: 'other' }], {}, {}), C0, '2026-11-29T18:00:00Z', NOW)).refused).toContain('cancelled');
  }
  // the line in a failed job proves nothing, and the reads stop at the log budget
  {
    const many = Array.from({ length: LOGS_MAX + 3 }, (_, i) => ({ id: `j${i}`, name: `job ${i}`, state: 'passed' as const }));
    const r = reader([{ id: '12', state: 'passed', at: '2026-11-29T18:06:00Z' }], { '12': [{ id: 'f', name: 'release', state: 'failed' }, ...many] }, { f: LINE(C0) });
    const v = await pipelineVerdict(r, C0, '2026-11-29T18:00:00Z', NOW);
    expect(v.state).toBe('refused');
    expect(v.refused).toContain(`in the ${LOGS_MAX} logs read`);
    expect(r.read.length).toBe(LOGS_MAX);
  }
  // a forge that hides pipelines from the sign-in is refused with what the sign-in needs
  {
    const hidden: Reader = { pipelines: async () => { throw new HttpError(403, 'u', 'Resource not accessible by integration'); }, jobs: async () => [], log: async () => '', landed: async (sha) => [sha] };
    expect((await pipelineVerdict(hidden, C0, '2026-11-29T18:00:00Z', NOW)).refused).toContain('actions read');
  }
});

