/**
 * The estate's agent templates on an item (ORC-0060): the ones the catalog
 * lets the reader see and the item's kind offers, and handing the item to
 * one, which delegates it to that template's agent.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { badRequest } from '../http.ts';
import { body, principal } from './common.ts';
import { handTo, itemOffer } from '../catalog/templates.ts';

const HandBody = z.object({ template: z.string().trim().min(1).max(120) }).strict();

export function templateRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/items/:item/templates', summary: "The estate's agent templates this item may be handed to (ORC-0060): offered on its kind, with an agent here that reaches its space, and seen by the reader as the catalog shows it to them, so a template held for vetting is offered to its vetting audience alone (ORY-2005). mayHand says whether the reader is its owner, who alone hands it over; error says why the catalog did not answer", tag: 'templates', params: ['item'], auth: 'viewer', responses: { '200': '{ templates: [{ name, title, discipline, version, owner, model, tested, agentId }], mayHand, error? }' } });
  app.get('/items/:item/templates', async (c) => c.json(await itemOffer(ctx, principal(c), c.req.param('item'))));
  reg.add({ method: 'post', path: '/items/:item/hand', summary: "Hand the item to an agent template by name: the catalog is asked again, and the item is delegated to the template's agent, which fires its delegation jobs and goes onto the broker. Only the owner hands it over; sent twice with one Idempotency-Key, it lands once", tag: 'templates', params: ['item'], body: { template: 'the template, by name' }, auth: 'author', responses: { '200': '{ status, key, line, template }' } });
  app.post('/items/:item/hand', async (c) => {
    const k = c.req.header('idempotency-key')?.trim();
    if (!k || k.length > 200) throw badRequest('a hand-over carries an Idempotency-Key header of at most 200 characters, so one sent twice lands once');
    const r = await handTo(ctx, principal(c), c.req.param('item'), (await body(c, HandBody)).template, k);
    return c.json({ status: r.status, key: r.key, line: r.line, template: r.template });
  });
  return app;
}
