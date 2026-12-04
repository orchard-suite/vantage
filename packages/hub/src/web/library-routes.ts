/**
 * The Library and the search page (VAN-5017), and the old addresses they
 * replace: All documents, Starred, and Shared with you (`/?show=`), the
 * search on the home page (`/?q=`), and a space's Documents tab
 * (`/w/:workspace?tab=documents`, with its folder). Mounted before the home
 * and workspace pages, so an old link is sent on before either draws.
 */
import { Hono, type MiddlewareHandler } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import { memberWorkspaces } from '../authz.ts';
import { notFound, unauthorized } from '../http.ts';
import { BUNDLE_SCRIPT, bundleHtml, bundleModel, libraryBundles } from './bundle-page.ts';
import { appPage, type FramePlace } from './frame.ts';
import { FORM_ICON } from './shell-panel.ts';
import { frameWorkspaces, type HomeUser } from './home.ts';
import { homeDocuments } from './home-data.ts';
import { workspaceFolders } from './workspace-data.ts';
import { favoriteList } from '../favorites/model.ts';
import { LIBRARY_SCRIPT } from './library.ts';
import { LIBRARY_PAGE_SCRIPT, libraryBody, libraryQuery } from './library-page.ts';
import { searchBody, searchFilter, searchRows } from './search-page.ts';

type FrameUserOf = (p: Principal) => Promise<HomeUser & { readonly admin: boolean }>;

/** Where an old home or workspace address goes now, if it is one the Library or search replaced. */
export function replacedBy(path: string, q: Readonly<Record<string, string | undefined>>): string | undefined {
  if (path === '/') {
    const words = q['q']?.trim();
    if (words) return `/search?q=${encodeURIComponent(words)}`;
    const show = q['show'];
    if (show === 'all' || show === 'starred' || show === 'shared') {
      const p = new URLSearchParams();
      if (show !== 'all') p.set('show', show);
      if (q['in']) p.set('space', q['in']);
      if (q['sort'] === 'name') p.set('sort', 'name');
      if (q['layout'] === 'list') p.set('layout', 'list');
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

export function libraryRoutes(ctx: AppContext, frameUser: FrameUserOf, agents: AgentSetup): Hono<HubEnv> {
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
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const query = libraryQuery(c.req.query());
    const here = query.space ? workspaces.find((w) => w.slug === query.space) : undefined;
    const folders = here ? await workspaceFolders(ctx.db, here) : undefined;
    const user = await frameUser(p);
    const starredSpaces = user.favorites ? favoriteList(user.favorites, new Set(workspaces.map((w) => w.slug))).map((f) => f.slug) : [];
    const bundles = here ? [] : await libraryBundles(ctx, p);
    const { title, body } = libraryBody({ userId: p.userId, admin: p.admin, workspaces, documents, query, nav: user.shell!, starredSpaces, ...(folders ? { folders } : {}), bundles, now: Date.now() });
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    ctx.log.debug('library.render', { userId: p.userId, documents: documents.length, kind: query.kind ?? null, space: query.space ?? null, show: query.show ?? null });
    // Narrowed to one space, the Library is that space's Docs: the panel keeps the space open with its Docs tree lit.
    const place: FramePlace = here ? { kind: 'workspace', slug: here.slug } : query.show === 'starred' ? { kind: 'starred' } : query.show === 'shared' ? { kind: 'shared' } : { kind: 'library' };
    const docs = here ? documents.filter((d) => d.workspaceId === here.id && d.form !== 'kind').map((d) => ({ slug: d.slug, name: d.name, icon: FORM_ICON[d.form] })) : undefined;
    const crumbs = here ? [{ label: 'Docs' }] : [{ label: 'Library', href: '/library' }, ...(title !== 'Library' ? [{ label: title }] : [])];
    return c.html(appPage({ title, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user, workspaces: spaces, sharedCount: shared, starredCount: starred, place, ...(here ? { node: 'docs' as const } : {}), ...(docs ? { docs } : {}), agents, crumbs, body }, LIBRARY_SCRIPT + LIBRARY_PAGE_SCRIPT));
  });

  // A bundle's page (VAN-3049): what it holds, who reads it, and the reader's acts. The Library lists every bundle.
  app.get('/bundles', (c) => c.redirect('/library', 302));
  app.get('/bundles/:bundle', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const m = await bundleModel(ctx, p, c.req.param('bundle'));
    if (!m) throw notFound(`bundle ${c.req.param('bundle')}`);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    ctx.log.debug('bundle.render', { userId: p.userId, bundle: m.b.slug, standing: m.standing, documents: m.documents.length });
    return c.html(appPage({ title: m.b.name, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'library' }, agents, crumbs: [{ label: 'Library', href: '/library' }, { label: m.b.name }], body: bundleHtml(m) }, BUNDLE_SCRIPT));
  });

  app.get('/search', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const q = c.req.query('q')?.trim() ?? '';
    const started = performance.now();
    const [found, workspaces] = await Promise.all([searchRows(ctx, p, q), memberWorkspaces(ctx.db, p)]);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    ctx.log.debug('search.render', { userId: p.userId, chars: q.length, hits: found.rows.length, ms: Math.round(performance.now() - started) });
    const body = searchBody({ q, rows: found.rows, spaces: found.spaces, ...searchFilter(c.req.query()) });
    return c.html(appPage({ title: q ? `Search: ${q}` : 'Search', nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'other' }, query: q, agents, crumbs: [{ label: 'Search' }], body }));
  });
  return app;
}
