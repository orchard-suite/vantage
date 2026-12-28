/**
 * The names of agents that came with none. An agent template signs in as an
 * application of its own (GRF-2009), and a sign-in provider's token may name
 * that application by its id alone, so the agent it makes here reads as "an
 * app" and an id nobody knows. The template's catalog entry says which
 * identity is its own, so the agent takes the template's name, as a job's
 * agent has. A name a person gave an agent is never touched. Each agent of
 * the company sign-in also keeps which template it is, or that it is none,
 * so the Agents page can tell Vantage's helpers from a person's own apps.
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
/** An agent still under the name the hub made for it. */
const UNNAMED = `revoked_at is null and name = '${unnamed("' || client || '")}'`;

const ListSchema = z.object({ entities: z.array(z.object({ key: z.string().min(1), fields: z.object({ identity: z.string().nullish() }).loose().default({}) }).loose()).default([]) }).loose();

/** An agent of the company sign-in nobody asked the catalog about yet. */
const UNTOLD = `revoked_at is null and template is null and host is null and client <> 'token' and client not like 'token:%' and not exists (select 1 from tokens t where t.agent_id = agents.id) and not exists (select 1 from oauth_grants g where g.agent_id = agents.id)`;

/** The organizations with an agent that has no name yet, or that nobody told a template from an app. */
export async function unnamedOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>(`select distinct org_id from agents where (${UNNAMED}) or (${UNTOLD})`)).map((r) => r.org_id);
}

/** Gives each unnamed agent whose identity a template's entry names that template's name; answers how many it named. A catalog that does not answer changes nothing, and the next pass reads again. */
export async function nameAgents(ctx: AppContext, orgId: string): Promise<number> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return 0;
  const log = ctx.log.child({ task: 'agents.names', orgId });
  let named = 0;
  try {
    const { entities } = ListSchema.parse(await catalogCall(ctx, orgId, setting, 'GET', `/v1/entities?blueprint=${TEMPLATE_BLUEPRINT}&fields=identity&limit=${ROWS}`));
    for (const e of entities) {
      const identity = e.fields.identity?.trim();
      if (!identity) continue;
      await ctx.db.query('update agents set template = $3 where org_id = $1 and client = $2 and revoked_at is null and template is distinct from $3', [orgId, identity, e.key]);
      named += (await ctx.db.query<{ id: string }>(`update agents set name = $3 where org_id = $1 and client = $2 and ${UNNAMED} returning id`, [orgId, identity, e.key])).length;
    }
    await ctx.db.query(`update agents set template = '' where org_id = $1 and ${UNTOLD}`, [orgId]);
  } catch (err) {
    log.warn('agents.names.failed', { error: (err as Error).message });
    return named;
  }
  log.info('agents.names', { named });
  return named;
}
