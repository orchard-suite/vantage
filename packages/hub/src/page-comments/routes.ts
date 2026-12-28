/**
 * A person's comments on parts of a page over HTTP (VAN-5068), at
 * /me/comments: only their person reads or changes them. A page's layer is
 * its drafts and the batches lately sent from it; each draft saves on its
 * own as it is written; a picture is kept in the person's own store the
 * moment it is added. Send is Sprout's (`type: comments` on a
 * conversation's send), which seals the drafts into a batch.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from '../api/openapi.ts';
import { body, principal } from '../api/common.ts';
import { HttpError } from '../http.ts';
import { ATTACHMENT_MAX_BYTES } from '../sprout/contract.ts';
import { checkedFile, servedAs } from '../sprout/attachments.ts';
import { QUOTE_CONTEXT_LENGTH, QUOTE_MAX_TEXT_LENGTH } from '../sprout/quotes.ts';
import { COMMENT_ID, COMMENT_MAX_LENGTH, PICTURES_PER_COMMENT, type CommentPicture, type PartAnchor } from './contract.ts';
import { draftPages, draftsOn, dropDraft, pictureHeld, pictureKey, saveDraft, sentOn } from './store.ts';

const PREFIX = '/me/comments';

const Page = z.string().min(1).max(2000).regex(/^\/(?!\/)/, 'a page is an address in the hub, starting with /');
const Words = z.string().max(300);
const Fraction = z.number().min(0).max(1);
const Anchor = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('passage'), text: z.string().min(1).max(QUOTE_MAX_TEXT_LENGTH), start: z.number().int().min(0), end: z.number().int().min(1), prefix: z.string().max(QUOTE_CONTEXT_LENGTH), suffix: z.string().max(QUOTE_CONTEXT_LENGTH) }).strict(),
  z.object({ kind: z.literal('box'), view: z.string().min(1).max(200), ids: z.array(z.string().min(1).max(200)).min(1).max(50), names: z.array(Words).max(50) }).strict(),
  z.object({ kind: z.literal('line'), view: z.string().min(1).max(200), id: z.string().min(1).max(200), from: z.string().min(1).max(200), to: z.string().min(1).max(200), label: Words }).strict(),
  z.object({ kind: z.literal('slide'), view: z.string().min(1).max(200), slide: z.number().int().min(0).max(999), region: z.object({ x: Fraction, y: Fraction, w: Fraction, h: Fraction }).strict(), words: z.string().max(500) }).strict(),
  z.object({ kind: z.literal('picture'), item: z.string().min(1).max(100), file: z.string().min(1).max(100), screen: Words.min(1), region: z.object({ x: Fraction, y: Fraction, w: Fraction, h: Fraction }).strict().optional(), finding: z.string().min(1).max(200).optional() }).strict(),
  z.object({ kind: z.literal('epic'), key: z.string().min(1).max(100), title: Words, alone: z.literal(true).optional() }).strict(),
]) satisfies z.ZodType<PartAnchor>;
const Picture = z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(200), mimeType: z.string().min(1).max(100), size: z.number().int().positive() }).strict() satisfies z.ZodType<CommentPicture>;
const Draft = z
  .object({ page: Page, title: z.string().max(300), address: z.string().min(1).max(512).optional(), anchor: Anchor, body: z.string().max(COMMENT_MAX_LENGTH), pictures: z.array(Picture).max(PICTURES_PER_COMMENT) })
  .strict()
  .refine((d) => d.body.trim() || d.pictures.length, 'a comment says something or shows a picture');

export function pageCommentRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const who = (c: Parameters<typeof principal>[0]) => {
    const p = principal(c);
    return { orgId: p.orgId, userId: p.userId };
  };
  const commentId = (id: string | undefined): string => {
    if (!id || !COMMENT_ID.test(id)) throw new HttpError(400, 'a comment id is 8 to 64 letters, digits, dashes, or underscores');
    return id;
  };

  reg.add({ method: 'get', path: PREFIX, summary: "The caller's own layer on a page: the comments they have not sent, oldest first, and the batches they sent from it lately, each comment with what came of it", tag: 'comments', auth: 'user', query: ['page'], responses: { '200': '{ drafts: [comment], sent: [batch] }' } });
  app.get(PREFIX, async (c) => {
    const page = Page.safeParse(c.req.query('page'));
    if (!page.success) throw new HttpError(400, 'name the page: ?page=/w/...');
    const { userId } = who(c);
    const [drafts, sent] = await Promise.all([draftsOn(ctx.db, userId, page.data), sentOn(ctx.db, userId, page.data)]);
    return c.json({ drafts, sent });
  });

  reg.add({ method: 'get', path: `${PREFIX}/pages`, summary: "Every page where the caller holds comments not sent, latest first, with how many", tag: 'comments', auth: 'user', responses: { '200': '{ pages: [{ page, title, count, updatedAt }] }' } });
  app.get(`${PREFIX}/pages`, async (c) => c.json({ pages: await draftPages(ctx.db, who(c).userId) }));

  reg.add({ method: 'put', path: `${PREFIX}/:id`, params: ['id'], summary: 'Save one comment not sent, made or changed: the page, the part it points at, what it says, and its pictures', tag: 'comments', auth: 'user', body: { page: '/w/...', title: 'the page title', address: 'optional: its thing', anchor: '{ kind: passage | box | line | slide | picture | epic, ... }', body: 'the comment', pictures: '[picture]' }, responses: { '200': 'the comment', '409': 'it is already sent, or the page holds the most a batch takes' } });
  app.put(`${PREFIX}/:id`, async (c) => {
    const id = commentId(c.req.param('id'));
    const d = await body(c, Draft);
    const u = who(c);
    // A picture is the caller's own, kept before the comment names it.
    for (const p of d.pictures) if (!servedAs(p.id) || (await ctx.blob.size(pictureKey(u.userId, p.id))) !== p.size) throw new HttpError(409, `${p.name} is not in your store; add it again`);
    return c.json(await saveDraft(ctx.db, u, id, d));
  });

  reg.add({ method: 'delete', path: `${PREFIX}/:id`, params: ['id'], summary: 'Remove one comment not sent', tag: 'comments', auth: 'user', responses: { '200': '{ ok }', '404': 'no such comment not sent' } });
  app.delete(`${PREFIX}/:id`, async (c) => {
    const { userId } = who(c);
    const pictures = await dropDraft(ctx.db, userId, commentId(c.req.param('id')));
    if (!pictures) throw new HttpError(404, 'no such comment waits to be sent');
    for (const p of pictures) if (!(await pictureHeld(ctx.db, userId, p.id))) await ctx.blob.delete(pictureKey(userId, p.id));
    return c.json({ ok: true });
  });

  reg.add({ method: 'post', path: `${PREFIX}/pictures`, summary: "Keep a picture for a comment in the caller's own store, as multipart/form-data with one file part: PNG, JPEG, GIF, or WebP", tag: 'comments', auth: 'user', responses: { '201': '{ id, name, mimeType, size }', '413': 'too large', '415': 'not a picture' } });
  app.post(
    `${PREFIX}/pictures`,
    bodyLimit({
      maxSize: ATTACHMENT_MAX_BYTES.image + 64 * 1024,
      onError: () => {
        throw new HttpError(413, `a picture is at most ${ATTACHMENT_MAX_BYTES.image / 1024 / 1024} MB`);
      },
    }),
    async (c) => {
      const { userId } = who(c);
      const form = await c.req.parseBody().catch(() => undefined);
      const file = form?.['file'];
      if (!(file instanceof File)) throw new HttpError(400, 'send multipart/form-data with one file part');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const f = checkedFile(file.name, file.type, bytes);
      if (f.kind !== 'image') throw new HttpError(415, 'a comment takes pictures: PNG, JPEG, GIF, or WebP');
      if ((await ctx.blob.size(pictureKey(userId, f.id))) === undefined) await ctx.blob.put(pictureKey(userId, f.id), bytes, f.served);
      const kept: CommentPicture = { id: f.id, name: file.name.slice(0, 200) || 'picture', mimeType: f.mimeType, size: bytes.length };
      return c.json(kept, 201);
    },
  );

  reg.add({ method: 'get', path: `${PREFIX}/pictures/:id`, params: ['id'], summary: "One of the caller's comment pictures", tag: 'comments', auth: 'user', responses: { '200': 'the picture', '404': 'not in your store' } });
  app.get(`${PREFIX}/pictures/:id`, async (c) => {
    const id = c.req.param('id');
    const served = servedAs(id);
    const bytes = served?.kind === 'image' ? await ctx.blob.get(pictureKey(who(c).userId, id)) : undefined;
    if (!bytes || !served) throw new HttpError(404, 'no such picture in your store');
    return new Response(bytes.slice(), { headers: { 'content-type': served.type, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable' } });
  });

  return app;
}
