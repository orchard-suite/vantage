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
import { COMMENT_ID, COMMENT_MAX_LENGTH, PARTS_PER_COMMENT, PICTURES_PER_COMMENT, onReview, type CommentPicture, type PartAnchor } from './contract.ts';
import { Picture } from './picture.ts';
import { batchOf, commentById, draftPages, draftsOn, dropDraft, pictureHeld, pictureKey, saveDraft, sentOn } from './store.ts';
import { answerOffer, withWork } from './work.ts';
import { cropFor, dropCrops } from './crops.ts';

const PREFIX = '/me/comments';

const Page = z.string().min(1).max(2000).regex(/^\/(?!\/)/, 'a page is an address in the hub, starting with /');
const Words = z.string().max(300);
const Fraction = z.number().min(0).max(1);
const Region = z.object({ x: Fraction, y: Fraction, w: Fraction, h: Fraction }).strict();
const Anchor = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('passage'), text: z.string().min(1).max(QUOTE_MAX_TEXT_LENGTH), start: z.number().int().min(0), end: z.number().int().min(1), prefix: z.string().max(QUOTE_CONTEXT_LENGTH), suffix: z.string().max(QUOTE_CONTEXT_LENGTH) }).strict(),
  z.object({ kind: z.literal('box'), view: z.string().min(1).max(200), ids: z.array(z.string().min(1).max(200)).min(1).max(50), names: z.array(Words).max(50) }).strict(),
  z.object({ kind: z.literal('line'), view: z.string().min(1).max(200), id: z.string().min(1).max(200), from: z.string().min(1).max(200), to: z.string().min(1).max(200), label: Words }).strict(),
  z.object({ kind: z.literal('slide'), view: z.string().min(1).max(200), slide: z.number().int().min(0).max(999), id: Words.min(1).optional(), beside: z.object({ before: Words.optional(), after: Words.optional() }).strict().optional(), whole: z.literal(true).optional(), region: Region, words: z.string().max(500), title: Words.optional(), parts: z.array(z.object({ name: Words.min(1), region: Region }).strict()).max(PARTS_PER_COMMENT).optional() }).strict(),
  z.object({ kind: z.literal('picture'), item: z.string().min(1).max(100), file: z.string().min(1).max(100), screen: Words.min(1), region: Region.optional(), finding: z.string().min(1).max(200).optional() }).strict(),
  z.object({ kind: z.literal('epic'), key: z.string().min(1).max(100), title: Words, alone: z.literal(true).optional() }).strict(),
  z.object({ kind: z.literal('work'), key: z.string().min(1).max(100), title: Words }).strict(),
  z.object({ kind: z.literal('sprint'), key: z.string().min(1).max(100), title: Words }).strict(),
]) satisfies z.ZodType<PartAnchor>;
const Draft = z
  .object({ page: Page, title: z.string().max(300), address: z.string().min(1).max(512).optional(), anchor: Anchor, body: z.string().max(COMMENT_MAX_LENGTH), pictures: z.array(Picture).max(PICTURES_PER_COMMENT), rule: z.literal(true).optional() })
  .strict()
  .refine((d) => d.body.trim() || d.pictures.length, 'a comment says something or shows a picture')
  .refine((d) => !d.rule || (onReview(d.anchor) && d.body.trim()), "a rule is words said on a sprint's review");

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
    return c.json({ drafts, sent: await withWork(ctx, principal(c), sent) });
  });

  reg.add({ method: 'get', path: `${PREFIX}/sent/:id`, params: ['id'], summary: "One batch of comments the caller sent, each with what came of it and the work it became", tag: 'comments', auth: 'user', responses: { '200': 'the batch', '404': 'not one of yours' } });
  app.get(`${PREFIX}/sent/:id`, async (c) => {
    const held = await batchOf(ctx.db, who(c).userId, c.req.param('id'));
    if (!held) throw new HttpError(404, 'no such batch of your comments');
    return c.json((await withWork(ctx, principal(c), [held]))[0]);
  });

  for (const [act, summary] of [['start', 'File and start the work a sent comment offers, as its person'], ['later', 'Let go of the work a sent comment offers: its answer stands, and nothing is filed']] as const) {
    reg.add({ method: 'post', path: `${PREFIX}/:id/${act}`, params: ['id'], summary, tag: 'comments', auth: 'user', responses: { '200': 'the batch, as it stands now', '403': 'an agent pressed it', '409': 'it offers no work now' } });
    app.post(`${PREFIX}/:id/${act}`, async (c) => c.json(await answerOffer(ctx, principal(c), commentId(c.req.param('id')), act === 'start')));
  }

  reg.add({ method: 'get', path: `${PREFIX}/pages`, summary: "Every page where the caller holds comments not sent, latest first, with how many", tag: 'comments', auth: 'user', responses: { '200': '{ pages: [{ page, title, count, updatedAt }] }' } });
  app.get(`${PREFIX}/pages`, async (c) => c.json({ pages: await draftPages(ctx.db, who(c).userId) }));

  reg.add({ method: 'put', path: `${PREFIX}/:id`, params: ['id'], summary: 'Save one comment not sent, made or changed: the page, the part it points at, what it says, and its pictures', tag: 'comments', auth: 'user', body: { page: '/w/...', title: 'the page title', address: 'optional: its thing', anchor: '{ kind: passage | box | line | slide | picture | epic | work | sprint, ... }', body: 'the comment', pictures: '[picture]', rule: "optional: true keeps it as a rule of the program's standard, on a sprint's review" }, responses: { '200': 'the comment', '409': 'it is already sent, or the page holds the most a batch takes' } });
  app.put(`${PREFIX}/:id`, async (c) => {
    const id = commentId(c.req.param('id'));
    const d = await body(c, Draft);
    const u = who(c);
    // A picture is the caller's own, kept before the comment names it.
    for (const p of d.pictures) if (!servedAs(p.id) || (await ctx.blob.size(pictureKey(u.userId, p.id))) !== p.size) throw new HttpError(409, `${p.name} is not in your store; add it again`);
    const saved = await saveDraft(ctx.db, u, id, d);
    // Drawn now, while the slide is as the person sees it, so it is there when their list draws it.
    void cropFor(ctx, principal(c), saved).catch((err: unknown) => ctx.log.warn('comments.crop', { comment: id, error: String(err) }));
    return c.json(saved);
  });

  reg.add({ method: 'delete', path: `${PREFIX}/:id`, params: ['id'], summary: 'Remove one comment not sent', tag: 'comments', auth: 'user', responses: { '200': '{ ok }', '404': 'no such comment not sent' } });
  app.delete(`${PREFIX}/:id`, async (c) => {
    const { userId } = who(c);
    const pictures = await dropDraft(ctx.db, userId, commentId(c.req.param('id')));
    if (!pictures) throw new HttpError(404, 'no such comment waits to be sent');
    for (const p of pictures) if (!(await pictureHeld(ctx.db, userId, p.id))) await ctx.blob.delete(pictureKey(userId, p.id));
    await dropCrops(ctx, userId, c.req.param('id'));
    return c.json({ ok: true });
  });

  reg.add({ method: 'get', path: `${PREFIX}/:id/crop`, params: ['id'], summary: "A small picture of the slide's part one of the caller's comments points at, as it was when they wrote it", tag: 'comments', auth: 'user', responses: { '200': 'the picture', '404': 'no such comment of yours, or no picture of its part' } });
  app.get(`${PREFIX}/:id/crop`, async (c) => {
    const held = await commentById(ctx.db, who(c).userId, commentId(c.req.param('id')));
    const bytes = held && (await cropFor(ctx, principal(c), held));
    if (!bytes) throw new HttpError(404, 'no picture of that comment\'s part');
    return new Response(bytes.slice(), { headers: { 'content-type': 'image/png', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=86400' } });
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
