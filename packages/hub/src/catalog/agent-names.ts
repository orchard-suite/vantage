/**
 * The names of agents that came with none. An agent that comes through the
 * company sign-in is an application there, and its token may name that
 * application by its id alone, so the agent it makes here reads as "an app"
 * and an id nobody knows. The catalog knows it one of two ways. An agent
 * template says which identity is its own (GRF-2009), and its agent takes
 * the template's name, as a job's agent has. Any other application is a
 * thing of its own there, found by its `app_id`: its agent takes that
 * thing's title and what it says the application is, and follows both when
 * they change. A name a person gave an agent is never touched.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { unnamed } from '../auth/agents.ts';
import { catalogCall } from './ask.ts';
import { catalogAsk } from './setting.ts';
import { TEMPLATE_BLUEPRINT } from './templates.ts';

/** The most templates one read takes; an estate keeps a handful. */
const ROWS = 200;
/** The applications one question names. */
const APPS = 50;
/** An agent still under the name the hub made for it. */
const UNNAMED = `name = '${unnamed("' || client || '")}'`;
/** A live agent of the company sign-in: it holds no key and no grant here. */
const SIGNED = `revoked_at is null and host is null and client <> 'token' and client not like 'token:%' and not exists (select 1 from tokens t where t.agent_id = agents.id) and not exists (select 1 from oauth_grants g where g.agent_id = agents.id)`;
/** The catalog was not asked about it, or long enough ago: an hour for one with no name yet, a day for the rest. */
const DUE = `(template is null or catalog_asked_at is null or catalog_asked_at < now() - case when ${UNNAMED} then interval '1 hour' else interval '1 day' end)`;

const text = z.string().nullish().transform((s) => s?.replace(/\s+/g, ' ').trim() || null);
const TemplatesSchema = z.object({ entities: z.array(z.object({ key: z.string().min(1), fields: z.object({ identity: text, runs: text }).loose().default({ identity: null, runs: null }) }).loose()).default([]) }).loose();
const AppsSchema = z.object({ entities: z.array(z.object({ title: text, fields: z.object({ app_id: text, description: text }).loose().default({ app_id: null, description: null }) }).loose()).default([]) }).loose();

/** The organizations with an agent of the company sign-in to ask the catalog about. */
export async function unnamedOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>(`select distinct org_id from agents where ${SIGNED} and ${DUE}`)).map((r) => r.org_id);
}

/** Tells each agent that signs in as a template's identity its template, and names one that has no name; answers how many it named. */
async function fromTemplates(ctx: AppContext, orgId: string, ask: (path: string) => Promise<unknown>): Promise<number> {
  let named = 0;
  const { entities } = TemplatesSchema.parse(await ask(`/v1/entities?blueprint=${TEMPLATE_BLUEPRINT}&fields=identity,runs&limit=${ROWS}`));
  for (const e of entities) {
    if (!e.fields.identity) continue;
    const of = [orgId, e.fields.identity, e.key];
    await ctx.db.query('update agents set template = $3, template_job = $4 where org_id = $1 and client = $2 and revoked_at is null and (template, template_job) is distinct from ($3, $4)', [...of, e.fields.runs !== null]);
    named += (await ctx.db.query(`update agents set name = $3 where org_id = $1 and client = $2 and revoked_at is null and ${UNNAMED} returning id`, of)).length;
  }
  await ctx.db.query(`update agents set template = '' where org_id = $1 and template is null and ${SIGNED}`, [orgId]);
  return named;
}

/** Gives each due agent that is no template's the title and the description of the application it signs in as; answers how many names changed. */
async function fromApps(ctx: AppContext, orgId: string, ask: (path: string) => Promise<unknown>): Promise<number> {
  const clients = (await ctx.db.query<{ client: string }>(`select distinct client from agents where org_id = $1 and template = '' and ${SIGNED} and ${DUE} order by client limit ${APPS}`, [orgId])).map((r) => r.client);
  if (!clients.length) return 0;
  const q = new URLSearchParams({ limit: String(ROWS), fields: 'app_id,description', filter: JSON.stringify({ field: 'app_id', op: 'in', value: clients }) });
  const { entities } = AppsSchema.parse(await ask(`/v1/entities?${q}`));
  let named = 0;
  for (const client of clients) {
    // A catalog may hold one application as two things: the one that says what it is speaks for both.
    const same = entities.filter((e) => e.title && e.fields.app_id === client);
    const app = same.find((e) => e.fields.description) ?? same[0];
    if (!app?.title) continue;
    const title = app.title.slice(0, 120);
    named += (await ctx.db.query(`update agents set name = $3 where org_id = $1 and client = $2 and revoked_at is null and (${UNNAMED} or name = catalog_name) and name <> $3 returning id`, [orgId, client, title])).length;
    await ctx.db.query('update agents set catalog_name = $3, about = $4 where org_id = $1 and client = $2 and revoked_at is null', [orgId, client, title, app.fields.description]);
  }
  return named;
}

/** Names the organization's agents from the catalog; answers how many it named. A catalog that does not answer changes no name, and a later pass asks again. */
export async function nameAgents(ctx: AppContext, orgId: string): Promise<number> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return 0;
  const log = ctx.log.child({ task: 'agents.names', orgId });
  const ask = (path: string): Promise<unknown> => catalogCall(ctx, orgId, setting, 'GET', path);
  let named = 0;
  try {
    named += await fromTemplates(ctx, orgId, ask);
    named += await fromApps(ctx, orgId, ask);
  } catch (err) {
    log.warn('agents.names.failed', { error: (err as Error).message });
  }
  await ctx.db.query(`update agents set catalog_asked_at = now() where org_id = $1 and ${SIGNED} and ${DUE}`, [orgId]);
  log.info('agents.names', { named });
  return named;
}
