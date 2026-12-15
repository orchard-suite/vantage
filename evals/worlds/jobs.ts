/**
 * What a job case's hub needs beside its world: a catalog that lists the
 * job's template and a job runtime to send fires to, both on a network
 * that answers from here, so a case installs its job and the hub fires it
 * as it would anywhere. The eval hub then stands where the runtime does:
 * the run signs in as the template's agent, under the fire's own name,
 * and finds what fired it in `fired.json`, as a runtime's prompt would
 * carry it.
 */
import type { CaseHub, SignIn } from '../../scripts/eval-hub.ts';
import type { Caller } from '../../packages/hub/src/evals/case-hub.ts';
import type { TestOptions } from '../../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { putSecret } from '../../packages/hub/src/secrets.ts';
import { createAgent } from '../../packages/hub/src/auth/agents.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask' };
const RUNNER = { events: 'https://runtime-events.example.com/v1/events', token: 'job-runner', pages: 'https://runtime.example.com/' };

/** The file in a run's workspace that says what fired it. */
export const FIRED_FILE = 'fired.json';

/** A job template as the catalog lists it. */
export interface Template {
  readonly key: string;
  readonly title: string;
  /** What one run works for: a workspace, or one person. */
  readonly runs: 'workspace' | 'personal';
  readonly tools: string;
  /** The model it names; `strongest` runs on the one the estate names. */
  readonly model?: string;
  /** The choices it offers, as the catalog writes them: `every: quarter, month`. */
  readonly settings?: string;
}

/** The hub's settings and network for a job case: a catalog that lists these templates, and a runtime that takes every fire and holds every person's grant. */
export const jobOptions = (...templates: readonly Template[]) => (): TestOptions => {
  const entities = templates.map((t) => ({ blueprint: 'agent_template', key: t.key, title: t.title, fields: { version: 1, owner: 'lead@example.com', runs: t.runs, tools: t.tools, model: t.model ?? 'claude-model', tested: 'passed', ...(t.settings ? { settings: t.settings } : {}) } }));
  const answer = async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === RUNNER.events) return Response.json({ state: 'queued' }, { status: 202 });
    if (/\/v1\/people\/[^/]+\/pass$/.test(url)) return Response.json({ held: true });
    if (url.includes('/v1/ingest/')) return Response.json(url.endsWith('/v1/ingest/runs') ? { id: 'run-1' } : {});
    if (url.includes('/v1/entities')) return Response.json({ entities });
    if (url.includes('/v1/query')) return Response.json({ columns: ['install', 'person', 'state', 'cost_usd', 'requested_at', 'run_id'], rows: [] });
    return new Response('{"error":"no route"}', { status: 404 });
  };
  return { env: { CATALOG_ASK: JSON.stringify(ASK), JOB_RUNNER: JSON.stringify(RUNNER) }, fetch: Object.assign(answer, { preconnect: () => undefined }) };
};

/** Gives the hub the secrets its catalog and runtime settings name. Call it before a job is installed. */
export async function jobSecrets(hub: CaseHub): Promise<void> {
  await putSecret(hub.ctx.db, hub.ctx.config.SECRETS_KEY, DEFAULT_ORG, ASK.token, 'ask-123');
  await putSecret(hub.ctx.db, hub.ctx.config.SECRETS_KEY, DEFAULT_ORG, RUNNER.token, 'runner-secret');
}

/** The newest fire of an install: its run's name, and what fired it. */
export async function lastFire(hub: CaseHub, install: string): Promise<{ run: string; trigger: Record<string, unknown> }> {
  const [fire] = await hub.ctx.db.query<{ run: string; event: { data: { trigger: Record<string, unknown> } } }>('select run, event from job_fires where install_id = $1 and held is null order by at desc, id desc limit 1', [install]);
  if (!fire) throw new Error(`install ${install} fired nothing`);
  return { run: fire.run, trigger: fire.event.data.trigger };
}

/** How the run of an install's newest fire signs in: a workspace job as its template's agent on a token `by`, an org admin, made; a personal job as its person. */
export async function firedRun(hub: CaseHub, job: { readonly install: string; readonly template: string; readonly by: Caller; readonly person?: Caller }): Promise<SignIn> {
  const fire = await lastFire(hub, job.install);
  const files = { [FIRED_FILE]: `${JSON.stringify({ install: job.install, trigger: fire.trigger }, null, 1)}\n` };
  // A job's runtime names the install as the run's kind, so the hub reads the run as a background run: its words are a draft, and it approves nothing.
  const runKind = `routine:${job.install}`;
  return job.person ? { who: job.person, agent: job.template, run: fire.run, runKind, files } : { who: job.by, agent: job.template, run: fire.run, runKind, install: job.install, files };
}

/** A workspace job's own agent, made before its run so a seed can grant it a standing delegation: the run's token signs it in. */
export async function jobAgent(hub: CaseHub, by: Caller, template: string): Promise<string> {
  return (await createAgent(hub.ctx.db, { orgId: DEFAULT_ORG, userId: by.userId, name: template, client: 'token' })).id;
}
