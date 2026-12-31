/** The requests a person keeps as drafts (VAN-3155 point 14): kept, sent, and taken away by their own person alone. `GET /items?list=asked` reads them, beside everything the person asked. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { DraftBody, dropDraft, keepDraft, sendDraft } from '../tracking/request-drafts.ts';
import type { HubEnv } from '../web/env.ts';
import { body, principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

const DRAFT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const PATH = '/me/request-drafts/:id';

export function requestDraftRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const idOf = (id: string | undefined): string => {
    if (!id || !DRAFT_ID.test(id)) throw new HttpError(400, 'a draft id is 8 to 64 letters, digits, dashes, or underscores');
    return id;
  };
  reg.add({ method: 'put', path: PATH, summary: 'Keep a request as a draft, new or changed, under an id the caller makes: read by the caller alone, until it is sent (VAN-3155)', tag: 'items', params: ['id'], body: { kind: 'the request kind of a space the caller may file into, by its address or prefix', title: 'what they need', body: 'optional', labels: 'optional: the type and what it asks', private: 'optional', for: 'optional: who asked, by email, when a member of the team writes it for them', about: 'optional: [catalog:<kind>:<key>, ...], the things of the catalog it is about (guide#one-thing-in-the-catalog)' }, auth: 'user', responses: { '403': 'the caller may not file there', '409': 'the draft is already sent, or the caller keeps the most they may' } });
  app.put(PATH, async (c) => c.json(await keepDraft(ctx, principal(c), idOf(c.req.param('id')), await body(c, DraftBody))));

  reg.add({ method: 'post', path: `${PATH}/send`, summary: 'File a draft as the request it says; sent twice, it answers the request the first one filed', tag: 'items', params: ['id'], auth: 'user', responses: { '200': '{ key, workspace }', '400': 'what the request still needs; the draft stays', '404': 'no such draft' } });
  app.post(`${PATH}/send`, async (c) => c.json(await sendDraft(ctx, principal(c), idOf(c.req.param('id')))));

  reg.add({ method: 'delete', path: PATH, summary: 'Take a draft away, sent or not; the request it became stays', tag: 'items', params: ['id'], auth: 'user', responses: { '404': 'no such draft' } });
  app.delete(PATH, async (c) => {
    await dropDraft(ctx, principal(c), idOf(c.req.param('id')));
    return c.json({ ok: true });
  });
  return app;
}
