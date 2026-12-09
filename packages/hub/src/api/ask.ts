/**
 * A small ask on a page (VAN-5042 point 12): one plain model call that
 * rewords a passage, titles it, or sums it up, and answers the text. The
 * page puts it in place and keeps what was there for Undo; nothing is saved
 * here.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { ASK_MAX_CHARS, AskBody, ASKS, smallAsk } from '../revise/ask.ts';

export function askRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'post', path: '/ask', summary: "A small ask on a page: one call to the organization's model that rewords a passage, gives it a title, or sums it up, metered to the caller like any other use. Nothing is saved", tag: 'generate', body: { ask: ASKS.join(', '), text: `the passage, at most ${ASK_MAX_CHARS} characters`, about: "optional: the page's title" }, auth: 'user', responses: { '200': '{ text, model }', '403': 'an admin turned model use off for the caller', '404': 'this hub has no model API', '429': "over the caller's or the organization's limit", '502': 'the model gave no answer' } });
  app.post('/ask', async (c) => {
    const r = await smallAsk(ctx, principal(c), await body(c, AskBody));
    return c.json({ text: r.text, model: r.model });
  });
  return app;
}
