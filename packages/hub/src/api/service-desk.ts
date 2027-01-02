/** A service desk over HTTP (VAN-5108, VAN-3224): the calls its people owe, and taking the next ticket. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { callsOwed, phonesToPick } from '../service-desk/calls.ts';
import { worked } from '../service-desk/queue.ts';
import { handOn } from '../service-desk/hand.ts';
import { takeNext } from '../service-desk/take.ts';
import type { HubEnv } from '../web/env.ts';
import { body, principal } from './common.ts';
import { idempotencyKey } from './items.ts';
import type { OpenApiRegistry } from './openapi.ts';

const TakeBody = z.object({ ticket: z.string().min(1).max(64).optional() }).strict();

const HandBody = z.object({ ticket: z.string().min(1).max(64), to: z.string().min(1).max(200), why: z.string().trim().min(1, 'say why in a line, so whoever gets it knows').max(2000) }).strict();

export function serviceDeskApi(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/service-desk/calls', summary: "The missed calls the caller's desks owe (VAN-3224), the one that runs out first at the top: each came to a phone queue a desk names, or to one the caller answers or runs, and nobody has reached its caller yet. Read from the estate's catalog as the caller, and kept nowhere", tag: 'service desk', auth: 'user', responses: { '200': '{ calls: [{ id, title, number, since, says, desk, owed: { what, at, late } }] }' } });
  app.get('/service-desk/calls', async (c) => {
    const p = principal(c);
    return c.json({ calls: await callsOwed(ctx, p, await worked(ctx, p)) });
  });

  reg.add({ method: 'get', path: '/service-desk/phones', summary: 'The phone queues the catalog shows the caller, by name: what a desk may name as its own', tag: 'service desk', auth: 'user', responses: { '200': '{ phones: [{ id, name }] }' } });
  app.get('/service-desk/phones', async (c) => c.json({ phones: await phonesToPick(ctx, principal(c)) }));

  reg.add({ method: 'post', path: '/service-desk/take', summary: "Put the caller's name on a ticket of a desk they work and answer the page to open. With no ticket named, or one somebody took a moment ago, it is the one owed most that nobody has; href is null when nothing is left. Only people who work a desk", tag: 'service desk', body: { ticket: "a ticket's id, as the queue lists it (optional)" }, auth: 'user', responses: { '200': '{ href }' } });
  app.post('/service-desk/take', async (c) => c.json(await takeNext(ctx, principal(c), (await body(c, TakeBody)).ticket)));

  reg.add({ method: 'post', path: '/service-desk/hand', summary: 'Hand a ticket of a desk the caller works on, with a line of why: to someone else who works that desk, who then has it and reads why in a note for the team, or to another desk, whose ticket it becomes and whose followers read why', tag: 'service desk', body: { ticket: "the ticket's key", to: "the email of a person on the ticket's desk, or the slug of another desk's space", why: 'why, in a line' }, auth: 'user', responses: { '200': '{ key, line }', '404': 'no such person on the desk, and no such desk' } });
  app.post('/service-desk/hand', async (c) => c.json(await handOn(ctx, principal(c), await body(c, HandBody), idempotencyKey(c))));

  return app;
}
