/**
 * A person's own office files over HTTP (VAN-5028 points 7 to 12): find
 * one by name, its card and versions, how the browser shows it, a PDF
 * copy, a new file, and a version from before put back. The text of a file
 * is at `files/<id>` through the five verbs; these are what the chat's
 * pages need beside them.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { HttpError, badRequest } from '../http.ts';
import { fileCard, filePdf, fileView, findFiles, makeFile, restoreFile, type FileRow } from '../files/store.ts';
import { restoredResult } from '../files/files.ts';
import { madeResult, newFile } from '../files/make.ts';

/** The largest file a person drops into the chat to save to their store. */
const DROP_MB = 25;

const NewSchema = z.object({ name: z.string().min(1).max(200), from: z.string().min(1).max(300).optional() }).strict();
const RestoreSchema = z.object({ version: z.string().min(1).max(40), expected: z.string().min(1).max(200) }).strict();

export function fileRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const tag = 'files';
  /** A new file, and the change it is, as every write answers one. */
  const made = (c: Context<HubEnv>, file: FileRow) => c.json({ file, results: [madeResult(ctx, file)] }, 201);

  reg.add({ method: 'get', path: '/files', summary: "Files in the caller's own store whose name or words hold q, as the store's search finds them, office files first (VAN-5028)", tag, query: ['q'], responses: { '409': 'no file store reaches the caller: an admin turns the files template on' } });
  app.get('/files', async (c) => c.json({ files: await findFiles(ctx, principal(c), c.req.query('q') ?? '') }));

  reg.add({
    method: 'post',
    path: '/files',
    summary: "A new file at the top of the caller's store: JSON {name} makes an empty Word or Excel file, and {name, from} a PowerPoint file of a Vantage deck; a file's own bytes with ?name= saves a file dropped into the chat. A name already there is refused, never written over",
    tag,
    query: ['name'],
    body: { name: 'the new file name, ending .docx, .xlsx, or .pptx', from: 'for a .pptx, the deck it is made of: workspace/document' },
    responses: { '201': 'the file, and results: the change as every write answers one', '409': 'a file of that name is there', '413': 'too large' },
  });
  app.post(
    '/files',
    bodyLimit({
      maxSize: DROP_MB << 20,
      onError: () => {
        throw new HttpError(413, `a file saved from the chat is at most ${DROP_MB} MB`);
      },
    }),
    async (c) => {
      const p = principal(c);
      const dropped = c.req.query('name');
      if (dropped !== undefined) {
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        if (!bytes.length) throw badRequest('send the file as the body');
        return made(c, await makeFile(ctx, p, dropped, bytes));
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
    return c.json(await fileView(ctx, principal(c), c.req.param('id')));
  });

  reg.add({ method: 'get', path: '/files/{id}/pdf', summary: 'A PDF copy of a file, as its store converts it', tag, params: ['id'] });
  app.get('/files/:id/pdf', async (c) => {
    const bytes = await filePdf(ctx, principal(c), c.req.param('id'));
    // The file's page shows it in a frame.
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return c.body(ab, 200, { 'content-type': 'application/pdf', 'content-disposition': 'inline', 'cache-control': 'private, no-store', 'content-security-policy': "frame-ancestors 'self'" });
  });

  reg.add({ method: 'post', path: '/files/{id}/restore', summary: 'Put a version from before back as the newest, while the file still holds the version expected; the version it held stays in its history', tag, params: ['id'], body: { version: 'a version id the card lists', expected: 'the version the file holds now, as the card read it' }, responses: { '409': 'the file changed since' } });
  app.post('/files/:id/restore', async (c) => {
    const r = await body(c, RestoreSchema);
    const file = await restoreFile(ctx, principal(c), c.req.param('id'), r.version, r.expected);
    return c.json({ file, results: [restoredResult(ctx, file)] });
  });

  return app;
}
