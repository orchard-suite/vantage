/** What the foot of a page shows and its words link to (VANW-267): what links to it, the glossary terms it uses, and, on a glossary page, what names each term. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { scopedDocumentById } from './common.ts';
import { hiddenIn } from '../access/narrowing.ts';
import { maybe } from '../db/db.ts';
import { badRequest, notFound } from '../http.ts';
import { pageWords, termsNamedIn, termsOn } from '../glossary/named.ts';
import { linkedToPage, namedList } from '../identity/linked.ts';

export function linkedRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/documents/:id/linked', summary: "What links to one page of a document, as the caller may see it: each page, record, item, and journal passage by its title; where each glossary word the page uses with no markup opens; and, on a glossary page, what names each of its terms", tag: 'things', params: ['id'], query: ['view', 'opens'], auth: 'viewer' });
  app.get('/documents/:id/linked', async (c) => {
    const { p, workspace, document } = await scopedDocumentById(ctx, c, 'viewer');
    const view = c.req.query('view');
    if (!view) throw badRequest('name the page: ?view=<its id>');
    const [at, hidden] = await Promise.all([maybe<{ path: string | null }>(ctx.db, "select path from things where home_id = $1 and kind = 'view' and name = $2 and deleted_at is null", [document.id, view]), hiddenIn(ctx.db, p, workspace.id)]);
    const path = at?.path ?? '';
    if (hidden.pages.get(document.id)?.has(path)) throw notFound('page');
    // A page with a part kept from its reader says nothing of the words in that part (VAN-2012).
    const whole = !hidden.sections.get(document.id)?.has(path) && !hidden.withheld.get(document.id)?.has(path);
    const [from, words, defined] = await Promise.all([linkedToPage(ctx, p, document.id, view, c.req.query('opens') === '1'), whole ? pageWords(ctx, p, { documentId: document.id, view, workspace }) : {}, whole ? termsOn(ctx, document.id, view) : []]);
    const named = await termsNamedIn(ctx, p, defined);
    const terms = await Promise.all(defined.map(async (t, i) => [t.term_id, await namedList(ctx, p, named[i]!, workspace.id)] as const));
    return c.json({ from: await namedList(ctx, p, from, workspace.id), words, terms: Object.fromEntries(terms.filter(([, l]) => l.in.length)) });
  });

  return app;
}
