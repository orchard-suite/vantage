/**
 * The caller's own stack and packs over HTTP (ORC-0080): the layers of
 * instructions every session of theirs reads, which the Vantage plugin's
 * session-start hook gives a laptop's agent, and the packs the estate's
 * Toolshed says they hold. Both read only; a person reads only their own.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { forbidden } from '../http.ts';
import { maybe } from '../db/db.ts';
import { personStack } from '../sprout/stack.ts';
import { holding } from '../toolshed/packs.ts';

export function stackRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const person = (c: Parameters<typeof principal>[0]) => {
    const p = principal(c);
    if (p.connector || p.token?.kind === 'automation' || p.module) throw forbidden('only a person has a stack of instructions');
    return p;
  };

  reg.add({ method: 'get', path: '/me/stack', summary: "The caller's stack of instructions (ORC-0080 point 7), lowest first: the estate's, each domain whose Toolshed pack they hold (those the space names, else every one), the space's, and their own (persona and standing instructions), each with its version; with ?space=<slug>, for work in that space, else for every team space they belong to. A laptop's session-start hook reads it", tag: 'auth', responses: { '200': '{ version, text, shared, session, parts: [{ layer: estate | domain | program | person, name, version, text }] }: shared is the estate and person layers every session reads alike; session is the domains and program this one works in' } });
  app.get('/me/stack', async (c) => {
    const p = person(c);
    const space = c.req.query('space');
    return c.json(await personStack(ctx, p, space ? { space } : {}));
  });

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
