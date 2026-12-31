/** A space's areas (VAN-2033, VAN-2037): list them, add one or change who it clears and who stewards it, remove an empty one, and the estate's list of area names. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { MEMBERS_MAX, MemberSchema } from '../workspace-members.ts';
import { areaAct, areasSeen, setAreaNames } from '../areas/space-area.ts';
import { AreaDefinitionSchema } from '../areas/definitions.ts';
import { ClearsSchema } from '../areas/clearance.ts';
import { foldTwin } from '../areas/fold.ts';

const AreaBody = z
  .object({
    members: z.array(MemberSchema).max(MEMBERS_MAX).optional(),
    replace: z.boolean().optional(),
    steward: z.string().trim().min(1).max(254).optional(),
  })
  .strict();

export function areaRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/workspaces/:workspace/areas', summary: "A space's areas the caller may know of: every one for its owner or a Platform admin, else the ones that clear them, each with its definition (what it holds, VAN-2040); and the estate's definitions an area may take", tag: 'workspaces', params: ['workspace'], auth: 'viewer' });
  app.get('/workspaces/:workspace/areas', async (c) => {
    const p = principal(c);
    const { space, areas, definitions } = await areasSeen(ctx, p, c.req.param('workspace'));
    return c.json({ space: space.slug, areas, names: definitions.map((d) => d.name), definitions });
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/areas/:name', summary: "Add an area to a space, named for what it protects, or change who it clears and who stewards it (VAN-2033); or open Everyone, which the whole organization reads and the space's authors write, with an empty body. The space's owner or a Platform admin", tag: 'workspaces', params: ['workspace', 'name'], body: { members: 'optional: [{ who, role: viewer|author }] the area clears', replace: 'optional: true sets the whole list', steward: 'optional: the cleared person who moves things out, by email' }, auth: 'user', responses: { '200': 'what changed' } });
  app.put('/workspaces/:workspace/areas/:name', async (c) => {
    const input = await body(c, AreaBody);
    return c.json({ message: await areaAct(ctx, principal(c), c.req.param('workspace'), { name: c.req.param('name'), ...input }) });
  });

  reg.add({ method: 'delete', path: '/workspaces/:workspace/areas/:name', summary: 'Remove an empty area of a space. The space\'s owner or a Platform admin', tag: 'workspaces', params: ['workspace', 'name'], auth: 'user', responses: { '200': 'removed' } });
  app.delete('/workspaces/:workspace/areas/:name', async (c) => {
    return c.json({ message: await areaAct(ctx, principal(c), c.req.param('workspace'), { name: c.req.param('name'), remove: true }) });
  });

  reg.add({ method: 'put', path: '/area-names', summary: "The estate's area definitions: what an area of each name holds (VAN-2033 point 2, VAN-2040). A Platform admin", tag: 'workspaces', body: { names: '[name or { name, line, holds: [{ kind, means }], not: [line] }]; a bare name keeps its starting definition, or holds nothing' }, auth: 'admin', responses: { '200': 'set' } });
  app.put('/area-names', async (c) => {
    const { names } = await body(c, z.object({ names: z.array(z.union([z.string().min(1).max(40), AreaDefinitionSchema])).min(1).max(20) }).strict());
    return c.json({ message: await setAreaNames(ctx, principal(c), names) });
  });

  reg.add({ method: 'post', path: '/workspaces/:workspace/fold', summary: 'Fold a twin restricted space into another space as its area, at the same address, keeping every key and the people it cleared by hand (VAN-2033). A Platform admin; dryRun says what it would do', tag: 'workspaces', params: ['workspace'], body: { into: 'the space it becomes an area of', area: "the area's name, from the estate's list", split: 'optional: [{ thing: a document slug or registry prefix, area: another area of into }]', clears: 'optional: [{ area, members: [{ who, role: viewer|author }] }], who an area it fills clears, in place of the people cleared by hand', dryRun: 'optional: true changes nothing, and lists who each area would clear' }, auth: 'admin', responses: { '200': 'what it did, or would do' } });
  app.post('/workspaces/:workspace/fold', async (c) => {
    const { into, area, split, clears, dryRun } = await body(c, z.object({ into: z.string().min(1).max(64), area: z.string().min(1).max(40), split: z.array(z.object({ thing: z.string().min(1).max(120), area: z.string().min(1).max(40) }).strict()).max(500).optional(), clears: ClearsSchema.optional(), dryRun: z.boolean().optional() }).strict());
    return c.json({ message: await foldTwin(ctx, principal(c), { twin: c.req.param('workspace'), into, name: area, split, clears, dryRun: dryRun === true }) });
  });

  return app;
}
