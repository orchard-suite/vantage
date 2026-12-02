/**
 * Department homes and the standards library over HTTP (VAN-3093): a
 * home's front page, the library's index and one scope's page, and an
 * admin's act that makes a home for a scope that has none. Each reads
 * through the same code the pages do.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { frontPage, makeHome } from '../scopes/homes.ts';
import { libraryIndex, libraryPage } from '../standards/library.ts';

const HomeBody = z.object({ scope: z.string().min(1) }).strict();

export function homeRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/scopes/:scope/front', summary: "A home's front page, for every signed-in person: the scope's domains with their lines, its people, its programs, and the names of its workspaces", tag: 'scopes', params: ['scope'], auth: 'user', responses: { '200': '{ scope, home: { slug, name, opens }, domains: [{ pin, lines }], people, programs, workspaces }', '404': 'no such scope, or it has no home' } });
  app.get('/scopes/:scope/front', async (c) => c.json(await frontPage(ctx, principal(c), c.req.param('scope'))));

  reg.add({ method: 'get', path: '/library/standards', summary: 'The standards library: every scope with the count of lines that bind it that the caller reads, and whether house lines are withheld', tag: 'standards', auth: 'user', responses: { '200': '{ scopes: [{ key, name, kind, depth, home?, lines, withheld }] }' } });
  app.get('/library/standards', async (c) => c.json({ scopes: await libraryIndex(ctx, principal(c)) }));

  reg.add({ method: 'get', path: '/library/standards/:scope', summary: "One scope in the library: each line that binds it, why (own, inherited, by domain), and every scope it reaches; house lines and exception detail only to the scope's members, org readers, and admins", tag: 'standards', params: ['scope'], auth: 'user', responses: { '200': '{ scope, edition?, domains, lines: [{ ref, title, line, binding, binds, why, how, topic?, reaches, exceptions }], withheld }', '404': 'no such scope' } });
  app.get('/library/standards/:scope', async (c) => c.json(await libraryPage(ctx, principal(c), c.req.param('scope'))));

  reg.add({ method: 'post', path: '/governance/domains/homes', summary: 'Make a home workspace for a scope of a kind that gets one and has none, owned by that scope, and bind it; an admin', tag: 'governance', auth: 'user', body: { scope: 'the scope id' }, responses: { '200': '{ status, batch, changes, moves, editions, workspace }' } });
  app.post('/governance/domains/homes', async (c) => {
    const p = principal(c);
    return c.json(await makeHome(ctx, p, (await body(c, HomeBody)).scope, p.surface));
  });
  return app;
}
