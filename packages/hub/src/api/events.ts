/**
 * The event door (VAN-3029, Orchard decision 1008): one CloudEvent in, in
 * structured JSON, from a module app or the estate's forwarder. Today it
 * takes a request to file, what a person sent back through Dispatch, and
 * hints that something changed elsewhere.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { badRequest } from '../http.ts';
import { MAIL_EVENT, REPLY_EVENT } from '../events/answers.ts';
import { takeEvent, REQUEST_EVENT } from '../events/door.ts';
import { WAITS_EVENT } from '../catalog/waits.ts';
import { TRACKER_EVENT } from '../sources/mirror-heard.ts';
import { FORGE_EVENT } from '../sources/forge-heard.ts';

export function eventRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'post', path: '/events', summary: `Take one CloudEvent in structured JSON (application/cloudevents+json) from a module app, its source app:<client id>; type ${REQUEST_EVENT} files a request (data: title, body, scope, asker by email, a new email a pending person, kind when the app works several, labels, and files, at most 5 of { name, data in base64 }), once per source and id, its words and files swept for secrets first, and the answer naming each kind cut out (secrets); type ${WAITS_EVENT} reads again from the catalog what waits on each person it names (data: people, by address); type ${TRACKER_EVENT} has each live mirror of the tickets' project read them again from the tracker (data: site, keys); type ${FORGE_EVENT} has each git connector that reads the repository run now, a hint it reads again before acting (data: repository as host/owner/name, branch); type ${REPLY_EVENT} is a person's answer to a notice of a request, from Dispatch alone: their public note, or their answer to what the notice asked (data: token, medium, from, vouched, text, files); type ${MAIL_EVENT} is mail to a space's address, from Dispatch alone, filed for its sender (data: address, subject, medium, from, vouched, text, files)`, tag: 'events', body: { specversion: '1.0', id: "the sender's own id; sent twice, it files once", source: 'app:<client id> of the app whose token sends it', type: REQUEST_EVENT, data: '{ title, body, scope, asker, kind, labels, files }, { people }, { site, keys }, or { repository, branch }' }, auth: 'user', responses: { '201': 'filed', '200': 'a repeat', '202': '{ event: heard, people }, { event: heard, mirrors, tickets }, or { event: heard, connectors }: the reads queued; { event: taken, key }, { event: held, reason } for mail that waits for the team of a space or for the catalog, or { event: dropped, reason } for what a person sent back', '409': 'what a person sent back can never be taken here, and why', '410': 'the notice takes no answer any more' } });
  app.post('/events', async (c) => {
    const raw = await c.req.json().catch(() => {
      throw badRequest('the body is one CloudEvent in structured JSON');
    });
    const took = await takeEvent(ctx, principal(c), raw);
    if (took.event !== 'filed') return c.json(took, 202);
    return c.json(took.answer, took.answer.status === 'done' ? 201 : 200);
  });
  return app;
}
