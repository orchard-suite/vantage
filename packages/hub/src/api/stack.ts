/**
 * Stacks and packs over HTTP (ORC-0080): the layers of
 * instructions every session of theirs reads, which the Vantage plugin's
 * session-start hook gives a laptop's agent, and the packs the estate's
 * Toolshed says they hold; and the names that estate's shed may use. All
 * read only; a person's own words are theirs alone to read.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { forbidden } from '../http.ts';
import { maybe } from '../db/db.ts';
import { stackAsked } from '../sprout/stack-see.ts';
import { stackWords } from '../toolshed/words.ts';
import { holding } from '../toolshed/packs.ts';

export function stackRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const person = (c: Parameters<typeof principal>[0]) => {
    const p = principal(c);
    if (p.connector || p.token?.kind === 'automation' || p.module) throw forbidden('only a person has a stack of instructions');
    return p;
  };

  reg.add({
    method: 'get',
    path: '/me/stack',
    summary: "The stack of instructions an agent reads (ORC-0080 point 7), in order: the organization's, the persona's, the layers the estate's shed hands out with the tools, the space's and its area's with ?space=<slug>, and the person's own. The caller's by default; ?who=chief is their chief of staff's, ?who=builder:<name> a builder's the shed declares, which holds nobody's own words, and, for an admin, ?who=role:<entry> what anyone in that entry of the shed is handed",
    tag: 'auth',
    query: ['space', 'who'],
    responses: { '200': '{ version, text, shared, session, parts: [{ layer: estate | persona | domain | space | area | person | role, name, version, text }], handed: { entries, layers, persona? }, missing: [layer] }: shared is all but where the work is; session is the space and area alone; handed is the entries of the shed its layers and its tools both come from; missing are layers handed out that hold no words yet', '404': 'no such builder or entry' },
  });
  app.get('/me/stack', async (c) => {
    const { where: _where, ...stack } = await stackAsked(ctx, person(c), c.req.query('who'), c.req.query('space'));
    return c.json(stack);
  });

  reg.add({ method: 'get', path: '/stack/words', summary: "The names an estate's shed may use, for the check that vets its file (toolshed shed check --hub): each layer that holds words here, each persona that is on, each agent template, and each unit of the org chart with the unit it is under. A pipeline's token reads it", tag: 'auth', responses: { '200': '{ layers: [name], personas: [name], templates: [name], units: { <name>: { under? } } }' } });
  app.get('/stack/words', async (c) => c.json(await stackWords(ctx, principal(c).orgId)));

  reg.add({ method: 'get', path: '/me/packs', summary: "The packs the caller holds, as the estate's Toolshed says now (ORC-0080 point 3): on laptops and in sessions, each with the ring that gives it them, its tools, and its shelf tools at a level. Read only; the hub keeps no copy", tag: 'auth', responses: { '200': '{ on: [{ target, packs: [{ pack, ring, person?, tools: [{ name, kind, version? }], shelf: [{ tool, level }] }] }] } or { error }', '404': 'this hub reads no Toolshed' } });
  app.get('/me/packs', async (c) => {
    const p = person(c);
    const who = await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [p.userId]);
    const held = who?.email ? await holding(ctx.config, who.email) : undefined;
    if (!held) return c.json({ error: 'this hub reads no Toolshed' }, 404);
    return c.json(held);
  });
  return app;
}
