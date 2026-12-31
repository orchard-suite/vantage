/**
 * The style builder and the style picker (VAN-3034). A steward edits a
 * style's draft in the builder: the hub draws it on a sample of every
 * layout and on the real decks that follow it, says which slides would no
 * longer fit, saves the same `style:` block an agent patches, and
 * publishes an edition. A reader picks a deck's style, or none, from the
 * published styles.
 */
import { Hono } from 'hono';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, scopedDocument, scopedDocumentById } from './common.ts';
import { headVersion } from '../documents/repo.ts';
import { readAttachments } from '../documents/assets.ts';
import { servedInputs } from '../documents/files.ts';
import { applyEdits } from '../documents/edit.ts';
import { defaultStyle, followingDecks, publishedStyles, publishStyle, RECHECK_MAX, shipStyles, styleImpact } from '../documents/styles.ts';
import { editionsOf } from '../documents/editions.ts';
import { changeText, write } from '../text/change.ts';
import { badRequest, notFound } from '../http.ts';
import { NO_RESOURCES } from '../render/resources.ts';

const DOC = '/documents/:id';
const STYLE = '/styles/:workspace/:doc';

/** A draft from the builder: the style block, and any file it brought, base64 by its path beside the style. */
const Draft = z.object({ style: z.record(z.string(), z.unknown()).optional(), files: z.record(z.string(), z.string()).optional() });

/** The style block as written in the document's text, not as resolved. */
function writtenStyle(yaml: string): Record<string, unknown> | undefined {
  const doc = parseYaml(yaml) as { style?: unknown } | null;
  return doc?.style && typeof doc.style === 'object' ? (doc.style as Record<string, unknown>) : undefined;
}

export function styleRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: `${DOC}/styles`, summary: "The published styles a deck of this document may name, newest edition each, and the default its space's scope carries", tag: 'styles', params: ['id'], auth: 'viewer', responses: { '200': '{ styles: [{ address, title, edition, note }], scopeDefault }' } });
  app.get(`${DOC}/styles`, async (c) => {
    const { p, workspace } = await scopedDocumentById(ctx, c, 'viewer');
    const scopeDefault = await defaultStyle(ctx, p.orgId, workspace.slug);
    return c.json({ styles: await publishedStyles(ctx, p.orgId), ...(scopeDefault !== undefined ? { scopeDefault } : {}) });
  });

  reg.add({ method: 'get', path: STYLE, summary: 'A style document as the builder edits it: its style block as written, its files, its editions, and whether the caller is a steward', tag: 'styles', params: ['workspace', 'doc'], auth: 'viewer', responses: { '200': '{ address, version, style, files, editions, canEdit }' } });
  app.get(STYLE, async (c) => {
    const { workspace, document } = await scopedDocument(ctx, c, 'viewer');
    const head = await headVersion(ctx.db, document);
    if (!head) throw notFound('version');
    const style = writtenStyle(head.yaml);
    if (!style) throw badRequest(`${workspace.slug}/${document.slug} has no style block; a style is a document with style: (guide#styles)`);
    return c.json({ address: `${workspace.slug}/${document.slug}`, title: document.name, version: head.id, style, files: head.attachments.map((a) => a.path), editions: await editionsOf(ctx.db, document.id), canEdit: workspace.role === 'author' });
  });

  reg.add({ method: 'post', path: `${STYLE}/preview`, summary: 'Draw a draft of the style: how each color reads, a sample of every layout, and the decks that follow the style with the slides that would not fit. Saves nothing', tag: 'styles', params: ['workspace', 'doc'], body: { style: 'the style block to draw; default the saved one', files: 'files the draft brings, base64 by path' }, auth: 'viewer', responses: { '200': '{ problems, contrast, sample, decks: [{ address, slides, problems, sheet }], more }' } });
  app.post(`${STYLE}/preview`, async (c) => {
    const { p, workspace, document } = await scopedDocument(ctx, c, 'viewer');
    const input = await body(c, Draft);
    const head = await headVersion(ctx.db, document);
    if (!head) throw notFound('version');
    const ref = `${workspace.slug}/${document.slug}`;
    const yaml = input.style ? applyEdits(head.yaml, [{ op: 'set', path: 'style', value: input.style }]) : head.yaml;
    const files: Record<string, Uint8Array> = { ...(await readAttachments(ctx, p.orgId, head.attachments)) };
    for (const [path, b64] of Object.entries(input.files ?? {})) files[path] = new Uint8Array(Buffer.from(b64, 'base64'));
    const base = (input.style?.['extends'] as string | undefined) ?? (writtenStyle(head.yaml)?.['extends'] as string | undefined);
    const published = { ...NO_RESOURCES, styles: base ? await shipStyles(ctx, p.orgId, [base]) : {} };
    const following = await followingDecks(ctx, p.orgId, ref);
    const decks = [];
    const serve = new Map<string, (text: string) => string>();
    // Each deck's pictures go by its own address, as the viewer reads them: its slides never cross to the drawing thread as bytes.
    for (const d of following.slice(0, RECHECK_MAX)) {
      const address = `${d.ws}/${d.slug}`;
      const { resources, served } = await servedInputs(ctx, { workspaceId: d.workspace_id, documentId: d.id, address, version: { org_id: p.orgId, attachments: d.attachments, yaml: d.yaml } });
      decks.push({ address, yaml: d.yaml, imports: d.imports, resources });
      serve.set(address, served);
    }
    const out = await ctx.render.run('stylePreview', { ref, yaml, files, published, decks });
    return c.json({ ...out, decks: out.decks.map((d) => ({ ...d, sheet: serve.get(d.address)?.(d.sheet) ?? d.sheet })), more: Math.max(0, following.length - RECHECK_MAX) });
  });

  reg.add({ method: 'put', path: STYLE, summary: 'Save the builder\'s draft as the style\'s head: the same style block an agent patches, and the files it brought. Only a steward, an author of the space, saves. Refused as any save is', tag: 'styles', params: ['workspace', 'doc'], body: { style: 'the style block', files: 'new files, base64 by path', expectedVersion: 'the version the builder loaded' }, auth: 'author', responses: { '200': '{ results }' } });
  app.put(STYLE, async (c) => {
    const { p, workspace, document } = await scopedDocument(ctx, c, 'author');
    const input = await body(c, Draft.extend({ style: z.record(z.string(), z.unknown()), expectedVersion: z.string().min(1) }));
    const head = await headVersion(ctx.db, document);
    if (!head) throw notFound('version');
    const address = `${workspace.slug}/${document.slug}`;
    const yaml = applyEdits(head.yaml, [{ op: 'set', path: 'style', value: input.style }]);
    const results = await write(ctx, p, [{ address, text: yaml, base: input.expectedVersion }], input.files, { message: 'style: edited in the builder', surface: p.surface });
    const said = changeText(results);
    return c.json({ results, message: said.text }, said.isError ? 400 : 200);
  });

  reg.add({ method: 'post', path: `${STYLE}/publish`, summary: "Publish the style's head as its next edition, with a note, and recheck every deck that follows it. Only a steward publishes", tag: 'styles', params: ['workspace', 'doc'], body: { note: 'what changed, for the people who use the style' }, auth: 'author', responses: { '200': '{ edition, decks: [{ address, problems }], more }' } });
  app.post(`${STYLE}/publish`, async (c) => {
    const { p, workspace, document } = await scopedDocument(ctx, c, 'author');
    const input = await body(c, z.object({ note: z.string().max(2000) }));
    const ref = `${workspace.slug}/${document.slug}`;
    const edition = await publishStyle(ctx, p, ref, input.note);
    return c.json({ edition, ...(await styleImpact(ctx, p.orgId, ref)) });
  });

  return app;
}
