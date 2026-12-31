/**
 * The text space over HTTP, for the laptop's working copy: what sits under
 * an address, a thing's whole text, one of a document's files, and a write
 * of many things with the versions they were read from. It is the same
 * text the agent verbs answer, read through the same module; here nothing
 * is cut to a size, because a program reads it and no model does.
 */
import { workspaceRole } from '../authz.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { assetKey, isArtifact } from '../documents/assets.ts';
import { injectHtmlPageTheme, pagePolicy } from '../sprout/page.ts';
import { badRequest, notFound } from '../http.ts';
import { parseAddress, partOf } from '../text/address.ts';
import { partOfThing } from '../text/parts.ts';
import { specialText } from '../text/read.ts';
import { listThings } from '../text/list.ts';
import { readThing, requireDocumentAt } from '../text/things.ts';
import { write } from '../text/change.ts';
import { REFUSED, REFUSES } from '../documents/check.ts';
import { KEYS_MAX } from '@vantage/model';
import { linksFor } from '../text/links.ts';
import { placeAddress } from '../text/items.ts';
import { keepRead } from '../leases/lease.ts';

const WriteBody = z.object({
  writes: z.array(z.object({ address: z.string().min(1).max(600), text: z.string().max(2_000_000), base: z.string().max(200).optional() })).max(500),
  assets: z.record(z.string(), z.string()).optional(),
  message: z.string().max(500).optional(),
});

export function textRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  /** The call's address. A call with none is told the call to make, and the names it sent in its place. */
  const address = (c: Context<HubEnv>) => {
    const value = c.req.query('address');
    if (!value) {
      const sent = Object.keys(c.req.query());
      throw badRequest(`address is required: name the thing as ?address=, such as ${new URL(c.req.url).pathname}?address=sales/plan${sent.length ? `; this call sent ${sent.join(', ')}` : ''}`);
    }
    return parseAddress(value);
  };

  reg.add({ method: 'get', path: '/text/list', summary: 'What sits under an address (a document, a registry, a record, or a space) as the files of a working copy: each with its address, version, and path', tag: 'text', query: ['address'], auth: 'viewer' });
  app.get('/text/list', async (c) => c.json({ things: await listThings(ctx, principal(c), address(c)) }));

  reg.add({ method: 'get', path: '/text/read', summary: 'The text form of one thing, or of the part its address names after # (SW-12#criteria, guide#jobs), with the version to send back when writing it', tag: 'text', query: ['address'], auth: 'viewer', responses: { '200': '{ address, version, text, lines? } (a part the hub works out has no version)' } });
  app.get('/text/read', async (c) => {
    const p = principal(c);
    const a = await placeAddress(ctx, p, address(c));
    const part = partOf(a);
    const special = await specialText(ctx, p, a);
    if (special !== undefined) return c.json({ address: c.req.query('address'), text: special });
    const t = await readThing(ctx, p, a);
    if (part === undefined) await keepRead(ctx, p, a, t.version);
    const piece = partOfThing(t, part);
    return c.json({ address: part === undefined ? t.address : `${t.address}#${part}`, version: t.version, text: piece.text, ...(part !== undefined && piece.range ? { lines: { from: piece.range.from, to: piece.range.to, of: piece.total } } : {}) });
  });

  reg.add({ method: 'get', path: '/text/file', summary: "One of a head version's files as bytes: a picture, a page, an artifact, or an imported file", tag: 'text', query: ['address'], auth: 'viewer' });
  app.get('/text/file', async (c) => {
    const a = address(c);
    if (a.kind !== 'page') throw badRequest('name a file of a document: workspace/document/path');
    const { doc, head } = await requireDocumentAt(ctx, principal(c), a, 'viewer');
    const imported = (head.imports ?? {})[a.page] ?? (head.imports ?? {})[`./${a.page}`];
    if (imported !== undefined) return c.body(imported, 200, { 'content-type': 'text/plain; charset=utf-8' });
    const file = head.attachments.find((x) => x.path === a.page);
    const bytes = file ? await ctx.blob.get(assetKey(doc.org_id, file.hash)) : undefined;
    if (!file || !bytes) throw notFound(`file ${a.page}`);
    // An HTML artifact opens as the page it is, under the sandbox a drawn page has: no origin, none of the reader's sign-in, nothing reached outside itself.
    if (isArtifact(a.page) && /\.html?$/i.test(a.page)) return c.body(injectHtmlPageTheme(new TextDecoder().decode(bytes)), 200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': pagePolicy(ctx.config.MEMBER_ORIGINS), 'x-content-type-options': 'nosniff' });
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, { 'content-type': file.contentType });
  });

  reg.add({ method: 'post', path: '/text/write', summary: `Write the whole text of many things. Writes to one document, its pages included, are one version; each thing saves whole or not at all. A write that names the version it was read from is merged line by line when the thing moved since. ${REFUSES}`, tag: 'text', body: { writes: '[{ address, text, base }]', assets: '{ path: base64 } for the one document written', message: 'what changed and why' }, auth: 'author', responses: { '200': '{ results: [{ address, status, version, message, preview }] }', ...REFUSED } });
  app.post('/text/write', async (c) => {
    const p = principal(c);
    const input = await body(c, WriteBody);
    return c.json({ results: await write(ctx, p, input.writes, input.assets, { message: input.message, surface: p.surface }) });
  });
  reg.add({ method: 'get', path: '/links', summary: `Where each key opens for the caller (VAN-0005): keys=VAN-12,SHOP-2001 answers { links: { <key>: { url, title, kind, aside } } }. A key that names nothing the caller may open is left out, so it stays plain text; a discarded item's key (VAN-3109) answers its pointer as aside (discarded, see SW-9), its url the item that replaced it. A term's key (term:cost-plus, VAN-3099) links the nearest term from the space at= names (or the one that holds document=<id>), its definition the title. At most ${KEYS_MAX} keys`, tag: 'text', query: ['keys', 'at', 'document'], auth: 'user' });
  app.get('/links', async (c) => {
    const keys = (c.req.query('keys') ?? '').split(',').map((k) => k.trim()).filter(Boolean);
    if (keys.length > KEYS_MAX) throw badRequest(`links reads at most ${KEYS_MAX} keys in one call`);
    const p = principal(c);
    const slug = c.req.query('at');
    const docId = c.req.query('document');
    const held = docId ? (await ctx.dbRead.query<{ workspace_id: string }>('select workspace_id from documents where id = $1 and org_id = $2', [docId, p.orgId]))[0]?.workspace_id : undefined;
    const at = slug ? (await workspaceAt(ctx, p, slug, 'viewer')).id : held && (await workspaceRole(ctx.db, p, held)) ? held : undefined;
    return c.json({ links: Object.fromEntries(await linksFor(ctx, p, keys, undefined, at)) });
  });

  return app;
}
