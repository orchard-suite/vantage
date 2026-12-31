/**
 * What stands beside a page, over HTTP: who keeps it and whether it is
 * fresh, a person's word that it is right, who keeps it next, each thing it
 * embeds, drawn for the reader who asks (VAN-3047), and what it says about
 * itself (VAN-3046). The page itself never waits for any of these.
 */
import { FieldValueSchema } from '@vantage/model';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, scopedDocumentById } from './common.ts';
import { badRequest } from '../http.ts';
import { EMBEDS_MAX, readEmbed } from '../embeds/read.ts';
import { keptIds } from '../embeds/target.ts';
import { confirmPage, keepPageAs, WINDOW_MAX, type PageAt } from '../pages/act.ts';
import { pageFacts, setPageFacts } from '../pages/fields.ts';
import { pageState, type PageState } from '../pages/read.ts';
import { parseAddress } from '../text/address.ts';
import { requireDocumentAt } from '../text/things.ts';

/** A page's keeping as the browser reads it; no page for a document that holds none. */
export interface PageAnswer {
  readonly page: PageState | null;
  /** The version it stands at, which a confirmation names. */
  readonly version: string;
}

const Named = z.string().min(1).max(300);
const ConfirmSchema = z.object({ document: Named, seen: z.string().min(1).max(60) }).strict();
const KeepSchema = z.object({ document: Named, owner: z.string().min(1).max(200).optional(), agents: z.boolean().optional(), window: z.number().int().min(0).max(WINDOW_MAX).optional() }).strict();
const FactsSchema = z
  .object({ document: Named, view: Named.optional(), fields: z.record(z.string(), FieldValueSchema.nullable()).optional(), archived: z.boolean().optional(), replacedBy: Named.nullable().optional(), agents: z.boolean().optional() })
  .strict();
const EmbedsSchema = z.object({ addresses: z.array(z.string().min(1).max(500)).min(1).max(EMBEDS_MAX) }).strict();

export function pageRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const tag = 'pages';
  const at = async (p: Principal, name: string, role: 'viewer' | 'author'): Promise<PageAt & { version: string }> => {
    const a = parseAddress(name);
    if (a.kind !== 'document') throw badRequest('document names one document: workspace/document');
    const { ws, doc, head } = await requireDocumentAt(ctx, p, a, role);
    return { workspace: ws, document: doc, version: head.id };
  };

  reg.add({ method: 'get', path: '/pages/keeping', summary: 'Who keeps a page, when a person last confirmed it, and whether it is fresh or each reason it is not; page is null for a document that holds none', tag, query: ['document'], auth: 'viewer' });
  app.get('/pages/keeping', async (c) => {
    const p = principal(c);
    const { version, ...page } = await at(p, c.req.query('document') ?? '', 'viewer');
    return c.json({ page: (await pageState(ctx, p, page)) ?? null, version } satisfies PageAnswer);
  });

  reg.add({ method: 'post', path: '/pages/confirm', summary: 'Say a page is right as it stands: a person who may write it, on the version they read. Its window starts again, its evidence moves to the code as it stands, and its open item ends', tag, body: { document: 'workspace/document', seen: 'the version the person read' }, responses: { '409': 'the page changed since it was read' }, auth: 'author' });
  app.post('/pages/confirm', async (c) => {
    const p = principal(c);
    const { document, seen } = await body(c, ConfirmSchema);
    const { version: _, ...page } = await at(p, document, 'author');
    return c.json({ page: await confirmPage(ctx, p, page, { surface: p.surface, seen }) });
  });

  reg.add({ method: 'patch', path: '/pages/keeping', summary: "Say who keeps a page, whether that person's agents may propose its changes, or how many days a confirmation holds (0 for good): who keeps it now, or a lead of its space", tag, body: { document: 'workspace/document', owner: 'me, or an email', agents: 'true or false', window: 'days' }, auth: 'author' });
  app.patch('/pages/keeping', async (c) => {
    const p = principal(c);
    const { document, ...change } = await body(c, KeepSchema);
    const { version: _, ...page } = await at(p, document, 'author');
    return c.json({ page: await keepPageAs(ctx, p, page, change, p.surface) });
  });

  reg.add({ method: 'get', path: '/pages/fields', summary: "What a document's pages say about themselves: each field its template or its folder's defines with its value, a person with their role and who they report to, when each page was last updated and by whom, and whether it is archived, replaced, or for agents only", tag, query: ['document'], auth: 'viewer' });
  app.get('/pages/fields', async (c) => {
    const p = principal(c);
    return c.json(await pageFacts(ctx, p, await at(p, c.req.query('document') ?? '', 'viewer')));
  });

  reg.add({ method: 'patch', path: '/pages/fields', summary: "Set a page's fields, archive it, name the document that takes its place, or keep it for agents, as one version", tag, body: { document: 'workspace/document', view: "the page, by its view's id; the first when left out", fields: '{ <field>: value, or null to clear it }', archived: 'true or false', replacedBy: 'workspace/document, or null', agents: 'true or false' }, responses: { '400': 'a value its field does not take, or a replacement that is not there' }, auth: 'author' });
  app.patch('/pages/fields', async (c) => {
    const p = principal(c);
    const { document, ...change } = await body(c, FactsSchema);
    return c.json(await setPageFacts(ctx, p, await at(p, document, 'author'), change, p.surface));
  });

  reg.add({ method: 'post', path: '/documents/:id/embeds', summary: `The things a page embeds, by address, each drawn for the caller with what they may see, up to ${EMBEDS_MAX} at a time`, tag, params: ['id'], body: { addresses: 'the addresses, as the page writes them' }, auth: 'viewer' });
  app.post('/documents/:id/embeds', async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'viewer');
    const { addresses } = await body(c, EmbedsSchema);
    const kept = await keptIds(ctx.dbRead, document.id);
    return c.json({ embeds: await Promise.all([...new Set(addresses)].map((a) => readEmbed(ctx, p, a, kept.get(a)))) });
  });
  return app;
}
