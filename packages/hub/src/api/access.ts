/**
 * Who reads what inside a workspace, over HTTP (VAN-2012). Both routes go
 * through the verb the MCP tool vantage_access uses.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { accessVerb, ACTS } from '../access/verb.ts';

const AccessBody = z.object({
  act: z.enum(ACTS),
  address: z.string().min(1).optional(),
  folder: z.string().min(1).optional(),
  readers: z.array(z.string().min(1)).max(200).optional(),
  patterns: z.array(z.string()).max(50).optional(),
  version: z.string().min(1).optional(),
});

export function accessRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/workspaces/:workspace/access', summary: "What is marked sensitive in a space, its patterns, and its held versions, as text; an author's", tag: 'access', params: ['workspace'], auth: 'author', responses: { '200': 'text' } });
  app.get('/workspaces/:workspace/access', async (c) => c.text(await accessVerb(ctx, principal(c), { act: 'show', address: c.req.param('workspace') })));

  reg.add({ method: 'post', path: '/workspaces/:workspace/access', summary: 'Mark a thing sensitive or clear the mark, set the patterns, or pass a held version; restrict and open answer with the areas that took their place (VAN-2033)', tag: 'access', params: ['workspace'], body: { act: 'restrict, open, mark, unmark, patterns, or pass', address: 'workspace/document, a page, or a page#heading; default the space', folder: "a folder's path, Plans / 2027", patterns: 'the whole list', version: 'with pass' }, auth: 'author', responses: { '200': '{ message }', '404': 'a thing that is not there, or is kept from the caller' } });
  app.post('/workspaces/:workspace/access', async (c) => {
    const input = await body(c, AccessBody);
    const ws = c.req.param('workspace');
    const address = input.address ?? ws;
    if (address.split('/')[0] !== ws) return c.json({ error: `the address must be in ${ws}` }, 400);
    return c.json({ message: await accessVerb(ctx, principal(c), { ...input, address }) });
  });

  return app;
}
