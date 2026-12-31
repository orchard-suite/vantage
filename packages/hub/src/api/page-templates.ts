/**
 * Page templates over HTTP (VAN-3046): what a new page in a space may start
 * from, how a template a space keeps stands, and its publishing.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { requireWorkspace } from '../authz.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, scopedDocumentById } from './common.ts';
import { publishEdition } from '../documents/editions.ts';
import { templatesIn, templateStanding } from '../documents/page-templates.ts';

export function pageTemplateRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  const here = '/workspaces/:workspace/page-templates';
  reg.add({ method: 'get', path: here, summary: 'The templates a new page of this space may start from: what spaces published to it, the nearest first, then the ones Vantage ships. Each with its sections and the Markdown a page starts as', tag: 'documents', params: ['workspace'], auth: 'viewer', responses: { '200': '{ templates: [{ ref, title, line, audience, sections, text, from? }] }' } });
  app.get(here, async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    return c.json({ templates: await templatesIn(ctx, p.orgId, ws) });
  });

  const publish = '/documents/:id/template';
  reg.add({ method: 'post', path: publish, summary: "Publish a page template's head as its next edition. It reaches its own space and every space whose owner is this space's scope or sits under it. An author of the space publishes", tag: 'documents', params: ['id'], body: { note: 'what changed, for the people who use the template' }, auth: 'author', responses: { '200': '{ edition, template }', '400': 'the document is no page template, or it has errors' } });
  app.post(publish, async (c) => {
    const { p, workspace, document } = await scopedDocumentById(ctx, c, 'author');
    const { note } = await body(c, z.object({ note: z.string().max(2000).default('') }));
    const edition = await publishEdition(ctx, p, 'template', `${workspace.slug}/${document.slug}`, note.trim());
    ctx.log.info('template.published', { documentId: document.id, edition: edition.edition, by: p.userId });
    return c.json({ edition, template: await templateStanding(ctx, p, workspace, document) });
  });

  return app;
}
