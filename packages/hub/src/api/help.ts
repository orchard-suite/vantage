/**
 * The guide over HTTP (VAN-5098): what the help beside a page says, where
 * a reader is in the book, the films of a program's guide, and what a
 * person says of a page that may be out of date. The words themselves are
 * read as text, at the address `help` or the guide's document.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { requireWorkspace } from '../authz.ts';
import { notFound, badRequest } from '../http.ts';
import { coveredFeatures, healthOf, pageOf } from '../guide/coverage.ts';
import { askDraft } from '../guide/draft.ts';
import { guideFile } from '../guide/book.ts';
import { guideAt, spaceGuide } from '../guide/of.ts';
import { guideAsk } from '../guide/read.ts';
import { keepPlace, markPage } from '../guide/seen.ts';
import { SHIPPED_KEY } from '../guide/shipped.ts';
import { guideHelp } from '../web/guide-model.ts';
import { mediaResponse } from '../web/guide-routes.ts';
import { timeZone } from '../day.ts';
import { guideRoutes as routesOf } from '@vantage/model';

const Guide = z.string().min(1).max(300).default(SHIPPED_KEY);
const PlaceBody = z.object({ guide: Guide, path: z.string().max(80).optional(), read: z.string().max(120).optional(), star: z.boolean().optional() }).strict();
const MarkBody = z.object({ space: z.string().min(1).max(120), page: z.string().min(1).max(160), act: z.enum(['right', 'away', 'keep']) }).strict();
const DraftBody = z.object({ space: z.string().min(1).max(120), page: z.string().min(1).max(160) }).strict();

export function helpRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const tag = 'help';

  reg.add({ method: 'get', path: '/help/files', summary: "A film, a picture, or a slide of a guide kept in a document (guide=space/document, path as its page names it), whole or the range asked for", tag, query: ['guide', 'path'], auth: 'viewer' });
  app.get('/help/files', async (c) => {
    const book = await guideAt(ctx, principal(c), c.req.query('guide') ?? '');
    const path = c.req.query('path') ?? '';
    const bytes = guideFile(book, path);
    if (!bytes) throw notFound(`file ${path}`);
    return mediaResponse(path, bytes, c.req.header('range'), 'private, max-age=31536000, immutable');
  });

  reg.add({ method: 'put', path: '/help/place', summary: "Keep where the caller is in a guide: the path they take through it, a chapter they read to its end, and whether they starred it", tag, body: { guide: `${SHIPPED_KEY} (Vantage's own, the default), or space/document`, path: 'optional: one of the guide\'s paths', read: 'optional: a chapter, by its id' }, responses: { '200': '{ path, read: [chapter] }' } });
  app.put('/help/place', async (c) => {
    const p = principal(c);
    const input = await body(c, PlaceBody);
    const book = await guideAt(ctx, p, input.guide);
    if (input.path !== undefined && !routesOf(book.guide).some((r) => r.id === input.path)) throw badRequest(`${book.name} has no path ${input.path}: ${routesOf(book.guide).map((r) => r.id).join(', ')}`);
    return c.json(await keepPlace(ctx.db, p, book, input));
  });

  reg.add({ method: 'post', path: '/help/marks', summary: "Say of a page of a program's guide that it is still right (right), that it goes because its feature is gone (away), or that it stays (keep)", tag, body: { space: "the program's space", page: 'the page, by its id', act: 'right | away | keep' }, auth: 'author', responses: { '200': '{ page, act }' } });
  app.post('/help/marks', async (c) => {
    const p = principal(c);
    const input = await body(c, MarkBody);
    const ws = await requireWorkspace(ctx.db, p, input.space, 'author');
    const book = await spaceGuide(ctx, p, ws);
    if (!book?.pages.has(input.page)) throw notFound(`page ${input.page} in the guide of ${ws.slug}`);
    await markPage(ctx.db, p, book, input.page, input.act);
    ctx.log.info('guide.mark', { guide: book.address, page: input.page, act: input.act });
    return c.json({ page: input.page, act: input.act });
  });

  reg.add({ method: 'post', path: '/help/drafts', summary: "Have a page of a program's guide written, or put right: files one item in the program's work and starts an agent on it. A page already asked for answers its item", tag, body: { space: "the program's space", page: 'the page, by its id, or feature:<id> for a feature with none' }, auth: 'author', responses: { '200': '{ item, line }' } });
  app.post('/help/drafts', async (c) => {
    const p = principal(c);
    const input = await body(c, DraftBody);
    const ws = await requireWorkspace(ctx.db, p, input.space, 'author');
    const [book, features] = [await spaceGuide(ctx, p, ws), await coveredFeatures(ctx, p, ws)];
    const why = book && features ? pageOf(await healthOf(ctx, p, book, features, timeZone()), input.page)?.says : undefined;
    return c.json(await askDraft(ctx, p, ws, book, { page: input.page, why, features: features ?? [] }));
  });

  reg.add({ method: 'get', path: '/help/:page', summary: "What the help beside a page says: a page of the guide in short, with its line, its film, the chapters that teach it, and each of its parts with its first paragraph. guide names another program's guide as space/document", tag, params: ['page'], query: ['guide'], responses: { '200': '{ title, line, href, film?, learn: [{ title, href, no? }], parts: [{ id, title, href, says }] }' } });
  app.get('/help/:page', async (c) => {
    const p = principal(c);
    const book = await guideAt(ctx, p, c.req.query('guide') ?? SHIPPED_KEY);
    const help = guideHelp(await guideAsk(ctx, p, book), c.req.param('page'));
    if (!help) throw notFound(`page ${c.req.param('page')} of ${book.name}`);
    return c.json(help);
  });

  return app;
}
