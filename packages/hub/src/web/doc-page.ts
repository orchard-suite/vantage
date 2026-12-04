/**
 * A document's page at /w/:workspace/:doc (VAN-5017): the viewer inside the
 * app frame. The rail, the Spaces panel with the space's Docs tree, and the
 * top bar (the scope path, Docs, the document; its star and its link) sit
 * around a canvas that takes the rest of the window, with the viewer's
 * tools floating over it. A reader with no seat in the hub (a guest link,
 * an embed) keeps the viewer's own bare page (html.ts).
 */
import { shownDocument } from '../access/narrowing.ts';
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { RateLimiter } from '../ratelimit.ts';
import { memberWorkspaces, workspaceBySlug } from '../authz.ts';
import { headVersion } from '../documents/repo.ts';
import { documentMovedTo, viewMovedTo } from '../identity/resolve.ts';
import { goneDocument, gonePage } from './gone-document.ts';
import { resolveFile } from './resolve.ts';
import { viewerBoot, viewerHtml } from './html.ts';
import { HUB_VERSION } from '../version.ts';
import { appPage } from './frame.ts';
import { frameWorkspaces, type HomeUser } from './home.ts';
import { homeDocuments } from './home-data.ts';
import { LIBRARY_SCRIPT } from './library.ts';
import { VIEW_AS_CSS, viewingBanner, type Viewing } from './view-as-banner.ts';

type FrameUserOf = (p: Principal) => Promise<HomeUser & { readonly admin: boolean }>;

/** The canvas inside the frame: the viewer mounts here and lays its tools over it as floating islands. */
export function docFrameBody(file: string, nonce: string): string {
  return `<div id="vantage" class="vt-doc" data-frame></div><script nonce="${nonce}">${viewerBoot(file)}</script><script nonce="${nonce}" src="/viewer.js?v=${HUB_VERSION}"></script>`;
}

export function docRoutes(ctx: AppContext, frameUser: FrameUserOf, agents: AgentSetup, viewing: (p: Principal, by: string) => Promise<Viewing>, guestLimiter: RateLimiter): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/w/:workspace/:doc', async (c) => {
    // A document that moved is sent there from its old address, with the view or box the link named. A view that
    // left by a split is sent to the document that holds it now; that answer can change, so it is not cached.
    const p = c.get('principal');
    const here = p ? await workspaceBySlug(ctx.db, p.orgId, c.req.param('workspace')) : undefined;
    const there = here && p ? await shownDocument(ctx.db, p, here.id, c.req.param('doc')) : undefined;
    const view = c.req.query('view');
    const moved = here && !there ? await documentMovedTo(ctx.db, here.org_id, here.id, c.req.param('doc')) : there && view ? await viewMovedTo(ctx.db, there.org_id, there.id, view) : undefined;
    if (moved) return c.redirect(`/w/${moved.split('/').map(encodeURIComponent).join('/')}${new URL(c.req.url).search}`, there ? 302 : 301);
    // A document that became a folder (VAN-3110): a page it held opens where it is now, and the document's own address opens the folder.
    const gone = here && !there ? await goneDocument(ctx.db, here, c.req.param('doc')) : undefined;
    if (gone) return view && gone.views[view] ? c.redirect(`${gone.views[view]}${new URL(c.req.url).search}`, 302) : c.html(gonePage(gone, c.get('nonce')));
    const file = `${c.req.param('workspace')}/${c.req.param('doc')}`;
    const { document } = await resolveFile(ctx, c, file, guestLimiter, { recordGuestOpen: false });
    // A style with no views of its own opens in its builder (VAN-3034).
    const head = p && here ? await headVersion(ctx.db, document) : undefined;
    if (head && /^style:/m.test(head.yaml) && !/^views:/m.test(head.yaml)) return c.redirect(`/styles/${file.split('/').map(encodeURIComponent).join('/')}`, 302);
    if (!p || !here) {
      const banner = p?.viewAs ? `<style>${VIEW_AS_CSS}</style>${viewingBanner(await viewing(p, p.viewAs.by), 'va-float')}` : '';
      return c.html(viewerHtml(file, document.name, c.get('nonce'), banner));
    }
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const mine = documents.filter((d) => d.workspaceId === here.id && d.form !== 'kind');
    const starredHere = mine.find((d) => d.id === document.id)?.starred ?? false;
    const link = new URL(`/w/${file.split('/').map(encodeURIComponent).join('/')}`, ctx.config.PUBLIC_URL).toString();
    const csrf = c.get('csrf');
    ctx.log.debug('doc.render', { userId: p.userId, document: document.id, framed: true });
    return c.html(
      appPage(
        {
          title: document.name,
          nonce: c.get('nonce'),
          ...(csrf ? { csrf } : {}),
          user: await frameUser(p),
          workspaces: spaces,
          sharedCount: shared,
          starredCount: starred,
          place: { kind: 'workspace', slug: here.slug },
          node: 'docs',
          crumbs: [{ label: 'Docs', href: `/library?space=${encodeURIComponent(here.slug)}` }, { label: document.name }],
          actions: [
            { label: starredHere ? `Remove the star from ${document.name}` : `Star ${document.name}`, icon: 'star', pressed: starredHere, data: { star: document.id } },
            { label: 'Copy the link', icon: 'link', copy: link },
          ],
          agents,
          body: `${docFrameBody(file, c.get('nonce'))}<div class="toast toast-float" id="toast" role="status" hidden><span></span></div>`,
        },
        LIBRARY_SCRIPT,
      ),
    );
  });
  return app;
}
