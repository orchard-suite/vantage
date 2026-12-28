/**
 * A person's own files (VAN-5028 points 8, 9, and 12): the Library's tab
 * Your files, and /files/:id for one, with the chat still beside it. Both
 * are drawn from the hub's own rows, so neither waits for the store: what
 * the store adds, a search's further rows or a file's preview, the browser
 * asks the files API for once the page shows, so a preview's key reaches
 * that browser alone. /files, where the tab was, sends on to it.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { HubEnv } from './env.ts';
import { unauthorized } from '../http.ts';
import { fileAddress } from '../files/address.ts';
import { fileHere, filesHome } from '../files/home.ts';
import { lookAt } from '../files/listed.ts';
import type { FileHere, FilesHome } from '../files/file-model.ts';
import { FILES_TAB, filesTabHref } from './files-model.ts';
import { sendPage } from './app-page.ts';

/** The tab: what was looked for, if anything, and the person's files as the hub knows them. */
export interface FilesView {
  readonly q: string;
  readonly home: FilesHome;
}

/** One file's page: the id its store gives it, its address for the chat, and what the hub knows of it. */
export interface FileView {
  readonly id: string;
  readonly address: string;
  readonly here: FileHere;
}

const LIBRARY = { label: 'Library', href: '/library' };

/** The Library's tab of the reader's own files. */
export async function filesTab(ctx: AppContext, c: Context<HubEnv>, p: Principal): Promise<Response> {
  const q = (c.req.query('q') ?? '').slice(0, 200);
  const [home] = await Promise.all([filesHome(ctx, p), lookAt(ctx, p)]);
  return sendPage(ctx, c, { title: FILES_TAB, place: { kind: 'library' }, crumbs: [LIBRARY, { label: FILES_TAB }], view: { kind: 'files', q, home } });
}

export function fileRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/files', (c) => c.redirect(filesTabHref((c.req.query('q') ?? '').slice(0, 200)), 302));

  app.get('/files/:id', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const { id, ...here } = await fileHere(ctx, p, c.req.param('id'));
    const name = here.file?.name;
    return sendPage(ctx, c, {
      title: name ?? 'A file',
      place: { kind: 'library' },
      crumbs: [LIBRARY, { label: FILES_TAB, href: filesTabHref() }, { label: name ?? 'File' }],
      ...(name ? { recent: { kind: 'file', id, label: name, title: name, href: `/files/${encodeURIComponent(id)}`, at: new Date().toISOString() } } : {}),
      view: { kind: 'file', id, address: fileAddress(id), here },
    });
  });

  return app;
}
