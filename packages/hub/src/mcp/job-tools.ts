/**
 * Running a job now, by hand (VAN-3112), from an agent: the same act as
 * Run now on Your jobs, so a command on a laptop or a Sprout conversation
 * starts its person's own job in the hub rather than doing the job's work
 * itself. Each call runs as the bearer's principal with the API's checks,
 * and the fire keeps who asked.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { guardFor } from './run.ts';
import { runNow } from '../jobs/run-now.ts';
import { visibleInstalls } from '../jobs/view.ts';
import { isOn, type Install } from '../jobs/install.ts';
import { badRequest } from '../http.ts';

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };
const text = (t: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

/** The install a job name means: an install id as it stands, or a template the caller's own personal job runs. */
async function installFor(ctx: AppContext, p: Principal, job: string): Promise<string> {
  const all = await visibleInstalls(ctx, p);
  if (all.some((i) => i.id === job)) return job;
  const named = all.filter((i) => i.template === job);
  if (!named.length) throw badRequest(`no job ${job} you can see; Your jobs (/settings/jobs) lists yours`);
  const mine = named.filter((i) => i.mode === 'personal' && i.people.some((x) => x.user === p.userId));
  const pick: readonly Install[] = mine.length ? mine : named;
  if (pick.length > 1) throw badRequest(`${job} is installed ${pick.length} times; name one by id: ${pick.map((i) => i.id).join(', ')}`);
  const i = pick[0]!;
  if (i.mode === 'personal' && mine.length && !isOn(i, p.userId)) throw badRequest(`your ${job} job is off; turn it on in Your jobs (/settings/jobs), then run it`);
  return i.id;
}

export function registerJobTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const log = ctx.log.child({ surface: 'mcp', userId: p.userId });
  const guarded = guardFor(log);

  server.registerTool(
    'vantage_job_run',
    {
      description:
        "Run a job once, now, as Run now does: your own personal job, or a space job you own. Name it by its template (day-brief runs your own) or its install id. The job must be on, and a budget still holds it back. ask tells this one run what to do; item names the done item a job that finished work starts runs for. Answers the run and where to read it; a fenced job's report lands in your Inbox when it ends. Never from a background run.",
      inputSchema: {
        job: z.string().describe('A template name, such as day-brief, or an install id'),
        ask: z.string().max(1000).optional().describe('What to do this once, in your words'),
        item: z.string().optional().describe("A done item's key, for a job that finished work starts"),
      },
    },
    guarded<{ job: string; ask?: string | undefined; item?: string | undefined }>('vantage_job_run', async ({ job, ask, item }) => {
      const id = await installFor(ctx, p, job);
      const fired = await runNow(ctx, p, id, { ask, item });
      if (fired.held) return text(`${job} is held, not run: ${fired.held}; vantage_read installs/${id} shows its runs`);
      return text(`started ${job} as run ${fired.run}; vantage_read installs/${id} shows its runs, and runs/${fired.run} what it did once it acts`);
    }),
  );
}
