/**
 * A person's own files beside the chat (VAN-5028 points 8 and 9): /files
 * finds one by name, and /files/:id shows one, with the chat still beside
 * it. The pages carry no file: each asks the files API from the browser,
 * so a preview's key reaches that browser alone.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { unauthorized } from '../http.ts';
import { fileAddress, requireFileId } from '../files/files.ts';
import { sendPage } from './app-page.ts';

/** The find page: what was asked for, if anything. */
export interface FilesView {
  readonly q: string;
}

/** One file's page: the id its store gives it, and its address for the chat. */
export interface FileView {
  readonly id: string;
  readonly address: string;
}

const MINE = { label: 'Your files', href: '/files' };

export function fileRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/files', async (c) => {
    if (!c.get('principal')) throw unauthorized();
    const q = (c.req.query('q') ?? '').slice(0, 200);
    return sendPage(ctx, c, { title: 'Your files', place: { kind: 'home' }, crumbs: [{ label: MINE.label }], view: { kind: 'files', q } });
  });

  app.get('/files/:id', async (c) => {
    if (!c.get('principal')) throw unauthorized();
    const id = requireFileId(c.req.param('id'));
    return sendPage(ctx, c, { title: 'A file', place: { kind: 'home' }, crumbs: [MINE, { label: 'File' }], view: { kind: 'file', id, address: fileAddress(id) } });
  });

  return app;
}
