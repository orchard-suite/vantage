/**
 * Bundles over HTTP (VAN-3049): the Library, one bundle, every change
 * through the verb the MCP tool vantage_bundle uses, and a whole bundle as
 * an archive, at the version its readers read now or at an edition.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { notFound } from '../http.ts';
import { bundleVerb, ACTS } from '../bundles/verb.ts';
import { bundleBySlug, readableBundles, stewards } from '../bundles/repo.ts';
import { archiveBundle } from '../bundles/archive.ts';

const Member = z.object({ address: z.string().min(1).optional(), folder: z.string().min(1).optional(), bundle: z.string().min(1).optional(), query: z.string().min(1).optional() }).strict();

export const BundleBody = z.object({
  act: z.enum(ACTS),
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(4000).optional(),
  summary: z.string().max(400).optional(),
  stewards: z.array(z.string().min(1)).max(50).optional(),
  audience: z.array(z.string().min(1)).max(200).optional(),
  listed: z.boolean().optional(),
  members: z.array(Member).max(200).optional(),
  note: z.string().max(2000).optional(),
  edition: z.number().int().positive().optional(),
  address: z.string().min(1).max(500).optional(),
  site: z.string().min(1).max(100).optional(),
  manifest: z.string().min(1).max(100).optional(),
});

export function bundleRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/bundles', summary: 'The Library: every bundle the caller reads, stewards, or may ask to join, as text', tag: 'bundles', auth: 'user', responses: { '200': 'text' } });
  app.get('/bundles', async (c) => c.text(await bundleVerb(ctx, principal(c), { act: 'list' })));

  reg.add({ method: 'get', path: '/bundles/:bundle', summary: 'One bundle: its stewards, audience, members, and editions, as text', tag: 'bundles', params: ['bundle'], auth: 'user', responses: { '200': 'text', '404': 'no such bundle, or one the caller may not see' } });
  app.get('/bundles/:bundle', async (c) => c.text(await bundleVerb(ctx, principal(c), { act: 'show', bundle: c.req.param('bundle') })));

  reg.add({ method: 'post', path: '/bundles/:bundle', summary: 'Make or change a bundle, add or take out members, delete it, publish an edition, join, ask, follow, or leave it, or act on its public sites', tag: 'bundles', params: ['bundle'], body: { act: 'save, add, remove, delete, edition, join, ask, follow, leave; a steward\'s site, pull, release, dark, or back', address: 'with pull and release: a workspace, a document, or a page', site: 'with dark and back: the site publication, when there are several', manifest: 'with back: the send to send again', name: 'with save', description: 'for people', summary: 'for agents', stewards: 'emails, or team:<slug>', audience: 'org, public, emails, team:<slug>, or scope:<id>', listed: 'the Library lists it to the organization', members: '[{ address } | { address, folder } | { bundle } | { query }]', note: 'with edition, ask, or join' }, auth: 'user', responses: { '200': '{ message }', '403': 'a steward act by someone who is not one, or a member the caller does not author' } });
  app.post('/bundles/:bundle', async (c) => {
    const input = await body(c, BundleBody);
    return c.json({ message: await bundleVerb(ctx, principal(c), { ...input, bundle: c.req.param('bundle') }) });
  });

  reg.add({ method: 'get', path: '/bundles/:bundle/archive', summary: 'A whole bundle as a zip, each document as the caller reads it; ?edition=N for an edition', tag: 'bundles', params: ['bundle'], auth: 'user', responses: { '200': 'a zip', '404': 'no such bundle or edition, or one the caller does not read' } });
  app.get('/bundles/:bundle/archive', async (c) => {
    const p = principal(c);
    const b = await bundleBySlug(ctx.db, p.orgId, c.req.param('bundle'));
    if (!b || !(stewards(b, p) || (await readableBundles(ctx.db, p)).has(b.id))) throw notFound(`bundle ${c.req.param('bundle')}`);
    const raw = c.req.query('edition');
    const edition = raw === undefined ? undefined : Number(raw);
    if (edition !== undefined && !(Number.isInteger(edition) && edition > 0)) return c.json({ error: 'edition is a whole number' }, 400);
    const out = await archiveBundle(ctx, p, b, edition);
    const name = `${b.slug}${out.edition ? `-edition-${out.edition}` : ''}.zip`;
    return c.body(out.zip.buffer.slice(out.zip.byteOffset, out.zip.byteOffset + out.zip.byteLength) as ArrayBuffer, 200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${name}"` });
  });

  return app;
}
