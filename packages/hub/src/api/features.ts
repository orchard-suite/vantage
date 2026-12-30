/**
 * The features a piece of work may name (VAN-3211, ORC-1030): its space's
 * program's domains and the features in them, read live from the catalog
 * as the reader may see them, narrowed by the words asked. The item names
 * what it picks in its feature and domain labels, with the one item write.
 * And the commits of a branch that owe an item where their space asks one
 * of every change (VAN-3201): a read a repository's check makes before it
 * merges, which changes nothing here.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { requireWorkspace } from '../authz.ts';
import { unfiledIn } from '../tracking/unfiled.ts';
import { findItem } from '../tracking/access.ts';
import { programFeatures, programKey } from '../catalog/features.ts';

/** The most features one answer lists; more words narrow the rest. */
const MOST = 40;
/** The most commits one check reads: a branch longer than this is sent in parts. */
export const CHECK_MOST = 500;
const UnfiledBody = z.object({ commits: z.array(z.object({ sha: z.string().regex(/^[0-9a-f]{7,40}$/), message: z.string().max(20_000) }).strict()).max(CHECK_MOST) }).strict();

export function featureRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/items/:item/features', summary: "The domains and features the item may name (VAN-3211): its space's program's, read live from the catalog as the reader may see them, those whose title or key holds the words in q first. Says why there are none: a space that serves no program, or a hub that reads no catalog", tag: 'items', params: ['item'], query: ['q'], auth: 'viewer', responses: { '200': '{ program?, domains: [{ key, title, team? }], features: [{ key, title, status?, domain? }], more?, says? }' } });
  app.get('/items/:item/features', async (c) => {
    const p = principal(c);
    const { item } = await findItem(ctx, p, c.req.param('item'));
    const ws = (await ctx.dbRead.query<{ program: string | null; scope: string | null }>('select program, scope from workspaces where id = $1', [item.workspaceId]))[0];
    const program = ws ? programKey(ws) : undefined;
    if (!program) return c.json({ domains: [], features: [], says: 'Its space serves no program, so it has no features to name.' });
    const got = await programFeatures(ctx, p, program);
    if (!got) return c.json({ program, domains: [], features: [], says: 'The catalog did not answer, so its features cannot be listed now.' });
    const words = (c.req.query('q') ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (x: { readonly key: string; readonly title: string }): boolean => words.every((w) => x.title.toLowerCase().includes(w) || x.key.toLowerCase().includes(w));
    const features = got.features.filter(fits).map((f) => ({ key: f.key, title: f.title, ...(f.status ? { status: f.status } : {}), ...(f.domain ? { domain: { key: f.domain.key, title: f.domain.title } } : {}) }));
    return c.json({ program, domains: got.domains.filter((d) => fits(d) || features.some((f) => f.domain?.key === d.key)), features: features.slice(0, MOST), ...(features.length > MOST ? { more: features.length - MOST } : {}), ...(got.domains.length || got.features.length ? {} : { says: 'Its program has no domains in the catalog yet: its repositories declare them in orrery.yaml.' }) });
  });
  reg.add({ method: 'post', path: '/workspaces/:workspace/unfiled', summary: "Which of a branch's commits owe an item under the space's rule (VAN-3201): none where only a new feature needs one, and each that names no item the hub has where every change does. It reads and changes nothing", tag: 'items', params: ['workspace'], body: { commits: `[{ sha, message }], at most ${CHECK_MOST}` }, auth: 'viewer', responses: { '200': '{ rule: features | all, unfiled: [{ sha, title }] }' } });
  app.post('/workspaces/:workspace/unfiled', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.dbRead, p, c.req.param('workspace'), 'viewer');
    return c.json(await unfiledIn(ctx, p.orgId, ws.id, (await body(c, UnfiledBody)).commits));
  });
  return app;
}
