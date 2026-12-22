/**
 * Reads how the jobs Vantage ships did on another hub (VAN-3216, ORC-0084):
 * its `/api/v1/jobs/scores`, which answers only while that organization
 * shares its scores, read with a token one of its admins made. Each job is
 * one entity, its counts and grade as facts. Scores carry no space, no
 * person, and no word a run wrote, so none comes in.
 */
import type { BatchEntity } from '../../batch.ts';
import { HttpError, type ConnectorContext } from '../../connector.ts';

interface Counts {
  readonly runs: number;
  readonly changes: number;
  readonly undone: number;
  readonly reworked: number;
  readonly declined: number;
  readonly overturned: number;
  readonly graded: number;
  readonly grade: number | null;
}

interface JobScore extends Counts {
  readonly template: string;
  readonly version: number | null;
  readonly by: { readonly version: Readonly<Record<string, Counts>>; readonly model: Readonly<Record<string, Counts>>; readonly guidance: Readonly<Record<string, Counts>> };
  readonly installs: { readonly live: number; readonly installed: number; readonly removed: number; readonly changed: number; readonly switched: number };
}

interface Scores {
  readonly release: string;
  readonly days: number;
  readonly jobs: readonly JobScore[];
}

const grades = (by: Readonly<Record<string, Counts>>): Record<string, number | null> => Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.grade]));
const share = (n: number, of: number): number | null => (of ? Math.round((n / of) * 1000) / 1000 : null);

/** The jobs another hub's organization shares the scores of, one entity each; none when it shares none. */
export async function readScores(ctx: ConnectorContext<unknown>, hub: { readonly base: string; readonly headers: Record<string, string> }): Promise<BatchEntity[]> {
  const url = `${hub.base}/api/v1/jobs/scores`;
  const res = await ctx.fetch(url, { headers: hub.headers, signal: ctx.signal });
  if (res.status === 404) {
    ctx.log.warn('vantage-hub shares no scores', { status: res.status });
    return [];
  }
  if (!res.ok) throw new HttpError(res.status, url, await res.text());
  const scores = (await res.json()) as Scores;
  return scores.jobs.map((j) => ({
    id: `job:${j.template}`,
    type: 'job-score',
    name: j.template,
    url: `${hub.base}/jobs/${encodeURIComponent(j.template)}`,
    facts: {
      release: scores.release,
      days: scores.days,
      version: j.version,
      runs: j.runs,
      graded: j.graded,
      grade: j.grade,
      undone: share(j.undone, j.changes),
      reworked: share(j.reworked, j.changes),
      declined: j.declined,
      overturned: j.overturned,
      installs: j.installs.live,
      removed: j.installs.removed,
      byVersion: grades(j.by.version),
      byModel: grades(j.by.model),
      byGuidance: grades(j.by.guidance),
    },
    display: [
      { fact: 'grade', label: 'Grade', value: j.grade === null ? 'none graded' : `${Math.round(j.grade * 100)} of 100` },
      { fact: 'runs', label: `Runs, last ${scores.days} days`, value: String(j.runs) },
      { fact: 'undone', label: 'Undone', value: `${Math.round((share(j.undone, j.changes) ?? 0) * 100)}%` },
      { fact: 'installs', label: 'Installs', value: String(j.installs.live) },
    ],
  }));
}
