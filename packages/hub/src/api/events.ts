/**
 * The event door (VAN-3029, Orchard decision 1008): one CloudEvent in, in
 * structured JSON, from a module app or the estate's forwarder. Today it
 * takes two types: a request to file, and the catalog's word that what
 * waits on some people changed.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { badRequest } from '../http.ts';
import { takeEvent, REQUEST_EVENT } from '../events/door.ts';
import { WAITS_EVENT } from '../catalog/waits.ts';

export function eventRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'post', path: '/events', summary: `Take one CloudEvent in structured JSON (application/cloudevents+json) from a module app, its source app:<client id>; type ${REQUEST_EVENT} files a request (data: title, body, scope, asker by email, kind when the app works several), once per source and id; type ${WAITS_EVENT} reads again from the catalog what waits on each person it names (data: people, by address)`, tag: 'events', body: { specversion: '1.0', id: "the sender's own id; sent twice, it files once", source: 'app:<client id> of the app whose token sends it', type: REQUEST_EVENT, data: '{ title, body, scope, asker, kind } or { people }' }, auth: 'user', responses: { '201': 'filed', '200': 'a repeat', '202': '{ event: heard, people }: the reads queued' } });
  app.post('/events', async (c) => {
    const raw = await c.req.json().catch(() => {
      throw badRequest('the body is one CloudEvent in structured JSON');
    });
    const took = await takeEvent(ctx, principal(c), raw);
    if (took.event === 'heard') return c.json(took, 202);
    return c.json(took.answer, took.answer.status === 'done' ? 201 : 200);
  });
  return app;
}
