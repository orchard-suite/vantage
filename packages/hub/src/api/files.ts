/**
 * A person's own office files over HTTP (VAN-5028 points 7 to 12): the
 * ones the hub knows by name, the store's own search, everything in their
 * own store in pages, a file's card and versions, how the browser shows
 * it, a PDF copy, a new file, what Sprout changed with its Undo, and a
 * deck's PowerPoint copy. The text of a file is at `files/<id>` through
 * the five verbs; these are what the pages need beside them. What reads
 * the store is asked apart from what the hub answers by itself, so a page
 * never waits for the store to show what the hub knows.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest, framedBy, HttpError } from '../http.ts';
import { askUndo } from '../files/changes.ts';
import { askCopy, keepUp } from '../files/copies.ts';
import { copiesHere } from '../files/copy-rows.ts';
import type { FileRow } from '../files/file-model.ts';
import { restoredResult } from '../files/files.ts';
import { fileCards } from '../files/home.ts';
import { knownFiles, listPage, listState } from '../files/listed.ts';
import { madeResult, newFile } from '../files/make.ts';
import { findFiles } from '../files/search.ts';
import { fileCard, fileGlance, filePdf, fileView, makeFile, restoreFile } from '../files/store.ts';
import { parseAddress } from '../text/address.ts';
import { requireDocumentAt } from '../text/things.ts';

/** The largest file a person drops into the chat to save to their store: the most the store takes in one save. */
const DROP_MB = 250;
/** The most cards one ask names. */
const CARDS = 100;

const NewSchema = z.object({ name: z.string().min(1).max(200), from: z.string().min(1).max(300).optional() }).strict();
const RestoreSchema = z.object({ version: z.string().min(1).max(40), expected: z.string().min(1).max(200) }).strict();
const UpdateSchema = z.object({ over: z.boolean().default(false) }).strict();
const KeepSchema = z.object({ keep: z.boolean() }).strict();

export function fileRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const tag = 'files';
  /** A new file, and the change it is, as every write answers one. */
  const made = (c: Context<HubEnv>, file: FileRow) => c.json({ file, results: [madeResult(ctx, file)] }, 201);

  reg.add({
    method: 'get',
    path: '/files',
    summary: "Files in OneDrive and on SharePoint sites the caller may open whose name or words hold q, as the store's own search finds them, 25 at a time; next, when there is one, is the from of the page after (VAN-5028)",
    tag,
    query: ['q', 'from'],
    responses: { '409': 'no file store reaches the caller: an admin turns the files template on' },
  });
  app.get('/files', async (c) => c.json(await findFiles(ctx, principal(c), c.req.query('q') ?? '', Number(c.req.query('from') ?? '0'), c.req.raw.signal)));

  reg.add({ method: 'get', path: '/files/known', summary: "The caller's files the hub knows whose name holds every word of q, newest first: their own store's names and the files they met here. It asks the store nothing", tag, query: ['q'] });
  app.get('/files/known', async (c) => {
    const p = principal(c);
    return c.json({ files: p.viewAs ? [] : await knownFiles(ctx.dbRead, p.userId, (c.req.query('q') ?? '').slice(0, 200)) });
  });

  reg.add({ method: 'get', path: '/files/all', summary: "Everything in the caller's own store by the hub's list of names, newest first, a page at a time; next, when there is one, is the after of the page that follows, and list says how the list stands", tag, query: ['after'] });
  app.get('/files/all', async (c) => {
    const p = principal(c);
    if (p.viewAs) return c.json({ files: [], list: { state: 'whole' } });
    const [page, list] = await Promise.all([listPage(ctx.dbRead, p.userId, c.req.query('after')), listState(ctx.dbRead, p.userId)]);
    return c.json({ ...page, list });
  });

  reg.add({ method: 'get', path: '/files/cards', summary: `What the hub knows of up to ${CARDS} files by id, each named by a file parameter: its facts, and what Sprout changed in it with each Undo. It asks the store nothing`, tag, query: ['file'] });
  app.get('/files/cards', async (c) => {
    const ids = [...new Set(c.req.queries('file') ?? [])];
    if (ids.length > CARDS) throw badRequest(`ask for ${CARDS} files or fewer`);
    return c.json({ cards: await fileCards(ctx, principal(c), ids) });
  });

  reg.add({ method: 'post', path: '/files/changes/{id}/undo', summary: 'Ask for the version before a change of Sprout to come back. It answers at once with the change as it stands; the worker puts the version back as the caller, only while nobody changed the file since', tag, params: ['id'], responses: { '202': 'the change, its Undo asked for', '409': 'the change has no version before it' } });
  app.post('/files/changes/:id/undo', async (c) => c.json({ change: await askUndo(ctx, principal(c), c.req.param('id')) }, 202));

  reg.add({ method: 'get', path: '/files/copies', summary: "The files the caller made from a document (workspace/document): a deck's PowerPoint copy and whether it still matches, or a page's last Word file or PDF", tag, query: ['document'] });
  app.get('/files/copies', async (c) => {
    const p = principal(c);
    const a = parseAddress(c.req.query('document') ?? '');
    if (a.kind !== 'document') throw badRequest('document names one document: workspace/document');
    return c.json(await copiesHere(ctx, p, (await requireDocumentAt(ctx, p, a, 'viewer')).doc));
  });

  reg.add({ method: 'post', path: '/files/copies/{id}/update', summary: 'Ask for a PowerPoint copy to be saved again from its deck, over the same file as a new version; over replaces a change made in PowerPoint, and a copy that is gone is saved as a new file. The worker does it as the caller', tag, params: ['id'], body: { over: 'true to replace a change made in PowerPoint' }, responses: { '202': 'asked for' } });
  app.post('/files/copies/:id/update', async (c) => {
    await askCopy(ctx, principal(c), c.req.param('id'), (await body(c, UpdateSchema)).over);
    return c.body(null, 202);
  });

  reg.add({ method: 'patch', path: '/files/copies/{id}', summary: 'Keep a PowerPoint copy up to date by itself once its deck is left alone a few minutes, or stop', tag, params: ['id'], body: { keep: 'true or false' } });
  app.patch('/files/copies/:id', async (c) => {
    await keepUp(ctx, principal(c), c.req.param('id'), (await body(c, KeepSchema)).keep);
    return c.body(null, 204);
  });

  reg.add({
    method: 'post',
    path: '/files',
    summary:
      "A new file in the caller's store, at the top or, with a folder before its name (Reviews/Stock.docx), in that folder: JSON {name} makes an empty Word or Excel file; {name, from} a PowerPoint file of a Vantage deck, or a Word file or PDF of a page here; a file's own bytes with ?name= saves a file dropped into the chat. A name already there is refused, never written over",
    tag,
    query: ['name'],
    body: { name: 'the new file name, ending .docx, .xlsx, .pptx, or .pdf', from: 'the page or deck it is made of: workspace/document' },
    responses: { '201': 'the file, and results: the change as every write answers one', '409': 'a file of that name is there', '413': 'too large' },
  });
  app.post(
    '/files',
    bodyLimit({
      maxSize: DROP_MB << 20,
      onError: () => {
        throw new HttpError(413, `a file saved here is at most ${DROP_MB} MB`);
      },
    }),
    async (c) => {
      const p = principal(c);
      const dropped = c.req.query('name');
      if (dropped !== undefined) {
        // The file goes on to the store as it comes, never held whole here.
        const stream = c.req.raw.body;
        if (!stream || c.req.header('content-length') === '0') throw badRequest('send the file as the body');
        return made(c, await makeFile(ctx, p, dropped, stream));
      }
      const n = await body(c, NewSchema);
      return made(c, await newFile(ctx, p, n.name, n.from));
    },
  );

  reg.add({ method: 'get', path: '/files/{id}', summary: "One file in the caller's store: its name, the version it holds, where it opens in its app, and the versions its store keeps, newest first", tag, params: ['id'] });
  app.get('/files/:id', async (c) => c.json(await fileCard(ctx, principal(c), c.req.param('id'))));

  reg.add({ method: 'get', path: '/files/{id}/view', summary: "How the caller's browser shows a file: the store's preview, a fresh key to it for this browser alone that is never kept or logged, and the hub's PDF copy and the file's own app when there is none", tag, params: ['id'] });
  app.get('/files/:id/view', async (c) => {
    c.header('cache-control', 'private, no-store');
    return c.json(await fileView(ctx, principal(c), c.req.param('id'), c.req.raw.signal));
  });

  reg.add({ method: 'get', path: '/files/{id}/glance', summary: "What a link to a file shows its reader before they open it: the file and its preview as the view answers them, or closed when their store lets them open none. It puts the file on no list of theirs", tag, params: ['id'] });
  app.get('/files/:id/glance', async (c) => {
    c.header('cache-control', 'private, no-store');
    return c.json(await fileGlance(ctx, principal(c), c.req.param('id'), c.req.raw.signal));
  });

  reg.add({ method: 'get', path: '/files/{id}/pdf', summary: 'A PDF copy of a file, as its store converts it', tag, params: ['id'] });
  app.get('/files/:id/pdf', async (c) => {
    const pdf = await filePdf(ctx, principal(c), c.req.param('id'), c.req.raw.signal);
    // The file's page shows it in a frame.
    return c.body(pdf.body, 200, { 'content-type': 'application/pdf', 'content-disposition': 'inline', 'cache-control': 'private, no-store', 'content-security-policy': framedBy(ctx.config.MEMBER_ORIGINS) });
  });

  reg.add({ method: 'post', path: '/files/{id}/restore', summary: 'Put a version from before back as the newest, while the file still holds the version expected; the version it held stays in its history', tag, params: ['id'], body: { version: 'a version id the card lists', expected: 'the version the file holds now, as the card read it' }, responses: { '409': 'the file changed since' } });
  app.post('/files/:id/restore', async (c) => {
    const r = await body(c, RestoreSchema);
    const file = await restoreFile(ctx, principal(c), c.req.param('id'), r.version, r.expected);
    return c.json({ file, results: [restoredResult(ctx, file)] });
  });

  return app;
}
