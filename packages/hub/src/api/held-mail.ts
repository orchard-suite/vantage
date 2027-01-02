/** The mail a space holds for its team (VAN-3163 point 2): who wrote, and the two ways its wait ends. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { dropMail, heldMail, thingsFor, tieMail } from '../events/held-mail.ts';
import type { HubEnv } from '../web/env.ts';
import { body, principal, who } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

const WORDS_MOST = 200;
const TieBody = z.object({ lane: z.string().trim().min(1).max(40).optional(), key: z.string().min(1).max(500) }).strict();

export function heldMailRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/held-mail', summary: "Mail to a space's address that waits for its team (VAN-3163), the longest first: its sender is on no list the space's lanes name, or the catalog did not answer yet. Its sender is never told. With space, that space's, for whoever writes it or works its desk; without, that of every desk the caller works", tag: 'service desk', query: ['space'], auth: 'user', responses: { '200': "{ mail: [{ id, space, from, subject, words, files, at, why: unknown | unanswered, tied: { href, run }, failed }], more }; tied is the thing its sender was tied to while the catalog adds them, failed the run that did not, and more how many wait past these", '404': 'no such space, or not one whose team the caller is of' } });
  app.get('/held-mail', async (c) => c.json(await heldMail(ctx, principal(c), c.req.query('space'))));

  reg.add({ method: 'get', path: '/held-mail/:id/things', summary: "The things on the space's lists in the catalog a held mail may be tied to, by the words in q, as the caller may see them there", tag: 'service desk', params: ['id'], query: ['q'], auth: 'user', responses: { '200': '{ things: [{ lane, kind, key, title }] }', '404': 'it waits no more, or the caller is not of the team', '502': 'the catalog did not answer' } });
  app.get('/held-mail/:id/things', async (c) => c.json({ things: await thingsFor(ctx, principal(c), c.req.param('id'), (c.req.query('q') ?? '').slice(0, WORDS_MOST)) }));

  reg.add({ method: 'post', path: '/held-mail/:id/tie', summary: "Say which thing on the lane's list the sender of a held mail belongs to. The list's own action in the catalog adds them as a contact, in the caller's name, and everything held from them is filed as their requests. Where that action waits for a yes, the mail waits with it and is filed by itself after. A person of the team only", tag: 'service desk', params: ['id'], body: { key: 'the key of the thing', lane: 'the lane whose list it is on; optional where one lane has a list' }, auth: 'user', responses: { '200': '{ key, href } of the request, or { waits, link } while the catalog has yet to add them', '403': 'an agent asked, or the catalog does not let the caller add a contact', '404': 'it waits no more, or the thing is not on the list', '409': 'the catalog did not add them, and why', '502': 'the catalog did not answer, so nothing changed' } });
  app.post('/held-mail/:id/tie', async (c) => {
    const p = principal(c);
    return c.json(await tieMail(ctx, p, who(p), c.req.param('id'), await body(c, TieBody)));
  });

  reg.add({ method: 'post', path: '/held-mail/:id/drop', summary: 'Drop a held mail: it is gone, and its sender hears nothing. A person of the team only', tag: 'service desk', params: ['id'], auth: 'user', responses: { '204': 'gone', '404': 'it waits no more, or the caller is not of the team' } });
  app.post('/held-mail/:id/drop', async (c) => {
    const p = principal(c);
    await dropMail(ctx, p, who(p), c.req.param('id'));
    return c.body(null, 204);
  });
  return app;
}
