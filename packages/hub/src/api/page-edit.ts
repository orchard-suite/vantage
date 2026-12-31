/** One page of a document as the browser's page editor reads and saves it (VAN-3046). */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { REFUSED, REFUSES } from '../documents/check.ts';
import { readPageText, savePageText } from '../documents/page-edit.ts';
import type { HubEnv } from '../web/env.ts';
import { body, scopedDocumentById } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

export function pageEditRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const page = '/documents/:id/page/:view';

  reg.add({ method: 'get', path: page, summary: "One doc view's Markdown, wherever the document keeps it, with the version to save it over", tag: 'documents', params: ['id', 'view'], auth: 'author', responses: { '200': '{ version, markdown }' } });
  app.get(page, async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'author');
    return c.json(await readPageText(ctx, p, document, c.req.param('view')));
  });

  reg.add({ method: 'put', path: page, summary: `Save one doc view's whole Markdown over the version it was read from. A page that moved since is merged line by line; where both sides changed the same lines nothing is saved and the answer is the page in parts, each side of each place in it. ${REFUSES}`, tag: 'documents', params: ['id', 'view'], body: { markdown: "the page's whole Markdown", base: 'the version it was read from', message: 'what changed' }, auth: 'author', responses: { '200': '{ status: saved | unchanged, version, owed }: owed is what the page still lacks of its template. Or { status: conflict, version, parts: [{ text } | { mine, theirs }] }', ...REFUSED } });
  app.put(page, async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'author');
    const input = await body(c, z.object({ markdown: z.string().max(2_000_000), base: z.string().min(1).max(200), message: z.string().trim().max(500).optional() }));
    return c.json(await savePageText(ctx, p, document, c.req.param('view'), { ...input, message: input.message || undefined }));
  });

  return app;
}
