/**
 * How the jobs Vantage ships are graded, over HTTP (VAN-3216): the brief a
 * reviewer reads for the run it was fired to grade, the grade it sends
 * back, and the scores an organization shares with Vantage's makers when
 * its admin opts in (ORC-0084). Scores carry counts and grades only: never
 * a space, a person, an item, or a word a run wrote.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { HttpError } from '../http.ts';
import { can } from '../roles.ts';
import { jobSettings } from '../jobs/install.ts';
import { GradeSchema, postGrade, reviewBrief } from '../jobs/review.ts';
import { jobMeasures, MEASURE_DAYS, type Measures } from '../jobs/measures.ts';
import { shippedJob } from '../jobs/shipped.ts';
import { HUB_VERSION } from '../version.ts';

const counts = (m: Measures): Measures => ({ runs: m.runs, changes: m.changes, undone: m.undone, reworked: m.reworked, declined: m.declined, overturned: m.overturned, graded: m.graded, grade: m.grade });
const each = (by: Readonly<Record<string, Measures>>): Record<string, Measures> => Object.fromEntries(Object.entries(by).map(([k, v]) => [k, counts(v)]));

export function jobGradeRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/jobs/review/{run}', summary: "The brief a reviewer grades one run by (VAN-3216): the job, its rubric, what the run changed and what people did to it since, and its words. Only the review run fired for that run, or an owner of the run's space, reads it", tag: 'jobs' });
  app.get('/jobs/review/:run', async (c) => {
    const brief = await reviewBrief(ctx, principal(c), c.req.param('run'));
    return c.text(brief.text, 200, { 'content-type': 'text/markdown; charset=utf-8' });
  });

  reg.add({ method: 'post', path: '/jobs/grades', summary: "A reviewer's grade of the run it was fired for (VAN-3216): each criterion of the job's rubric met or not, with why. The hub works out the score from the rubric's weights and keeps one grade per run", tag: 'jobs' });
  app.post('/jobs/grades', async (c) => c.json(await postGrade(ctx, principal(c), await body(c, GradeSchema)), 201));

  reg.add({ method: 'get', path: '/jobs/scores', summary: `How each job Vantage ships did here over the last ${MEASURE_DAYS} days, as counts and grades only (ORC-0084): read with a token an admin made, and only while the organization shares its scores`, tag: 'jobs' });
  app.get('/jobs/scores', async (c) => {
    const p = principal(c);
    if (p.via !== 'token' || p.agent !== undefined || !can(p, 'jobs', 'act')) throw new HttpError(403, "scores are read with a token an admin of the Jobs room made");
    if (!(await jobSettings(ctx.db, p.orgId)).shareScores) throw new HttpError(404, 'this organization shares no scores; an admin turns sharing on in the Jobs settings');
    const jobs = await jobMeasures(ctx, p.orgId);
    return c.json({
      product: 'vantage',
      release: HUB_VERSION,
      days: MEASURE_DAYS,
      jobs: jobs.map((m) => ({ template: m.template, version: shippedJob(m.template)?.version ?? null, ...counts(m), by: { version: each(m.by.version), model: each(m.by.model), guidance: each(m.by.guidance) }, installs: m.churn })),
    });
  });

  return app;
}
