/** A service desk over HTTP (VAN-5108, VAN-3224): the calls its people owe, and taking the next ticket. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { callsOwed, phonesToPick } from '../service-desk/calls.ts';
import { worked } from '../service-desk/queue.ts';
import { handOn } from '../service-desk/hand.ts';
import { calledInVain } from '../service-desk/called.ts';
import { checkedAnswer, decide, mayDecide, placeOf } from '../service-desk/playbook/decide.ts';
import { changesOf } from '../service-desk/playbook/facts.ts';
import { takeNext } from '../service-desk/take.ts';
import type { HubEnv } from '../web/env.ts';
import { badRequest, forbidden } from '../http.ts';
import { body, principal, who } from './common.ts';
import { idempotencyKey } from './items.ts';
import type { OpenApiRegistry } from './openapi.ts';

const TakeBody = z.object({ ticket: z.string().min(1).max(64).optional() }).strict();

const HandBody = z.object({ ticket: z.string().min(1).max(64), to: z.string().min(1).max(200), why: z.string().trim().min(1, 'say why in a line, so whoever gets it knows').max(2000) }).strict();

const CalledBody = z.object({ ticket: z.string().min(1).max(64) }).strict();

const AnswerBody = z.object({ pick: z.array(z.string().min(1).max(40)).min(1).max(20), with: z.record(z.string().max(40), z.string().max(2000)).default({}) }).strict();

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

  reg.add({ method: 'post', path: '/service-desk/called', summary: 'Say that the caller phoned whoever asked and nobody answered, on a ticket whose desk calls before it closes (VAN-3223). The team reads it, the ticket waits once more, and closes by itself when nobody answers', tag: 'service desk', body: { ticket: "the ticket's key" }, auth: 'user', responses: { '200': '{ key, line, until }', '400': 'the ticket does not wait for a call' } });
  app.post('/service-desk/called', async (c) => c.json(await calledInVain(ctx, principal(c), (await body(c, CalledBody)).ticket, idempotencyKey(c))));

  reg.add({ method: 'get', path: '/playbook/:space/:question/changes', summary: "What an answer to a question of a space's Playbook would change on its desk today, in a sentence or two, before anyone gives it (VAN-3223): `answer` is the answer as JSON, { pick: [choice ids], with: { detail: value } }. Only whoever decides it reads it", tag: 'service desk', query: ['answer'], auth: 'user', responses: { '200': '{ changes }' } });
  app.get('/playbook/:space/:question/changes', async (c) => {
    const p = principal(c);
    const place = await placeOf(ctx, p, c.req.param('space'));
    const { q, answer } = await checkedAnswer(ctx, place, c.req.param('question'), answerIn(c.req.query('answer')));
    if (!mayDecide(place, q)) throw forbidden('only whoever decides this reads what it would change');
    return c.json({ changes: place.desk ? await changesOf(ctx.dbRead, p.orgId, place.id, q.id, answer) : '' });
  });

  reg.add({ method: 'put', path: '/playbook/:space/:question', summary: "Decide a question of a space's Playbook (VAN-3223): its desk works by the answer from now on. The people who run the desk decide, with the space's owner; who may ask is the owner's alone. An answer that is a setting of the space writes that setting", tag: 'service desk', body: { pick: 'the ids of the choices', with: 'each detail by its id (optional; a detail left out takes its usual value)' }, auth: 'user', responses: { '200': '{ question }' } });
  app.put('/playbook/:space/:question', async (c) => {
    const p = principal(c);
    const question = c.req.param('question');
    await decide(ctx, p, who(p), await placeOf(ctx, p, c.req.param('space')), question, await body(c, AnswerBody));
    return c.json({ question });
  });

  return app;
}

/** An answer sent in an address. */
function answerIn(raw: string | undefined): z.infer<typeof AnswerBody> {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? '');
  } catch {
    throw badRequest('answer is JSON: { pick: [choice ids], with: { detail: value } }');
  }
  const a = AnswerBody.safeParse(value);
  if (!a.success) throw badRequest('answer is { pick: [choice ids], with: { detail: value } }');
  return a.data;
}
