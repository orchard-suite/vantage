/**
 * The Library, its tab of the reader's own files (files-routes.ts), and the
 * search page (VAN-5017), and the old addresses they
 * replace: All documents, Starred, and Shared with you (`/?show=`), the
 * search on the home page (`/?q=`), and a space's Documents tab
 * (`/w/:workspace?tab=documents`, with its folder). Mounted before the home
 * and workspace pages, so an old link is sent on before either draws.
 */
import { Hono, type MiddlewareHandler } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { memberWorkspaces } from '../authz.ts';
import { notFound, unauthorized } from '../http.ts';
import { bundleModel, bundleView, libraryBundles } from './bundle-page.ts';
import type { FramePlace } from './app-page.ts';
import { homeDocuments } from './home-data.ts';
import { workspaceFolders } from './workspace-data.ts';
import { favoriteList } from '../favorites/list.ts';
import { favoriteState } from '../favorites/repo.ts';
import { keepsFavorites } from '../favorites/write.ts';
import { readerScopes } from './shell-data.ts';
import { libraryModel } from './library-page.ts';
import { decidedLately } from './library-records.ts';
import { startOfToday } from '../floor/read.ts';
import { libraryQuery, libraryTitle } from './library-model.ts';
import { searchRows } from './search-page.ts';
import { searchFilter } from './search-model.ts';
import { sendPage } from './app-page.ts';
import { overrides } from '../roles.ts';
import { switchedOn } from '../live/switches.ts';
import { filesTab } from './files-routes.ts';


/** Where an old home or workspace address goes now, if it is one the Library or search replaced. */
export function replacedBy(path: string, q: Readonly<Record<string, string | undefined>>): string | undefined {
  if (path === '/') {
    const words = q['q']?.trim();
    if (words) return `/search?q=${encodeURIComponent(words)}`;
    const show = q['show'];
    if (show === 'all' || show === 'starred' || show === 'shared') {
      const p = new URLSearchParams();
      if (q['in']) p.set('space', q['in']);
      const words = [show !== 'all' ? `is: ${show}` : '', q['sort'] === 'name' ? 'sort: key' : ''].filter(Boolean).join(' ');
      if (words) p.set('query', words);
      const s = p.toString();
      return s ? `/library?${s}` : '/library';
    }
    return undefined;
  }
  const space = /^\/w\/([^/]+)$/.exec(path)?.[1];
  if (space && (q['tab'] === 'documents' || (q['folder'] && !q['tab']))) {
    const p = new URLSearchParams({ space: decodeURIComponent(space) });
    if (q['folder']) p.set('folder', q['folder']);
    return `/library?${p.toString()}`;
  }
  return undefined;
}

export function libraryRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const onward: MiddlewareHandler<HubEnv> = async (c, next) => {
    const to = replacedBy(new URL(c.req.url).pathname, c.req.query());
    if (to) return c.redirect(to, 301);
    await next();
  };
  app.get('/', onward);
  app.get('/w/:workspace', onward);

  app.get('/library', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const files = await switchedOn(ctx.dbRead, p.orgId, ctx.config.SPROUT_FILES_TEMPLATE);
    if (c.req.query('tab') === 'files') return files ? filesTab(ctx, c, p) : c.redirect('/library', 302);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const query = libraryQuery(c.req.query());
    const here = query.space ? workspaces.find((w) => w.slug === query.space) : undefined;
    const folders = here ? await workspaceFolders(ctx.db, here, p) : undefined;
    const [scopes, favorites] = await Promise.all([readerScopes(ctx, p.orgId, workspaces), keepsFavorites(p) ? favoriteState(ctx.db, p.orgId, p.userId) : Promise.resolve(undefined)]);
    const starredSpaces = favorites ? favoriteList(favorites, new Set(workspaces.map((w) => w.slug))).map((f) => f.slug) : [];
    const [bundles, records] = await Promise.all([here ? [] : libraryBundles(ctx, p), decidedLately(ctx, p)]);
    const typed = c.req.query('query');
    const model = libraryModel({ userId: p.userId, admin: overrides(p), workspaces, documents, query, ...(typed ? { typed } : {}), scopes, starredSpaces, ...(folders ? { folders } : {}), bundles, records, todayStart: startOfToday() });
    const title = libraryTitle(query, here ? model.spaces.find((s) => s.slug === here.slug) : undefined);
    ctx.log.debug('library.render', { userId: p.userId, documents: documents.length, kind: query.kind ?? null, space: query.space ?? null, show: query.show ?? null });
    // Narrowed to one space, the Library is that space's Docs: the panel keeps the space open with its Docs row lit.
    const place: FramePlace = here ? { kind: 'workspace', slug: here.slug } : query.show === 'starred' ? { kind: 'starred' } : query.show === 'shared' ? { kind: 'shared' } : { kind: 'library' };
    const crumbs = here ? [{ label: 'Docs' }] : [{ label: 'Library', href: '/library' }, ...(title !== 'Library' ? [{ label: title }] : [])];
    return sendPage(ctx, c, { title, place, ...(here ? { node: 'docs' as const } : {}), crumbs, view: { kind: 'library', ...model, files } });
  });

  // A bundle's page (VAN-3049): what it holds, who reads it, and the reader's acts. The Library lists every bundle.
  app.get('/bundles', (c) => c.redirect('/library', 302));
  app.get('/bundles/:bundle', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const m = await bundleModel(ctx, p, c.req.param('bundle'));
    if (!m) throw notFound(`bundle ${c.req.param('bundle')}`);
    ctx.log.debug('bundle.render', { userId: p.userId, bundle: m.b.slug, standing: m.standing, documents: m.documents.length });
    return sendPage(ctx, c, { title: m.b.name, place: { kind: 'library' }, crumbs: [{ label: 'Library', href: '/library' }, { label: m.b.name }], view: { kind: 'bundle', ...bundleView(m) } });
  });

  app.get('/search', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const q = c.req.query('q')?.trim() ?? '';
    const started = performance.now();
    const [found, files] = await Promise.all([searchRows(ctx, p, q), p.viewAs ? false : switchedOn(ctx.dbRead, p.orgId, ctx.config.SPROUT_FILES_TEMPLATE)]);
    ctx.log.debug('search.render', { userId: p.userId, chars: q.length, hits: found.rows.length, ms: Math.round(performance.now() - started) });
    return sendPage(ctx, c, { title: q ? `Search: ${q}` : 'Search', place: { kind: 'other' }, query: q, crumbs: [{ label: 'Search' }], view: { kind: 'search', q, rows: found.rows, spaces: found.spaces, files, ...searchFilter(c.req.query()) } });
  });
  return app;
}
