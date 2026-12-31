/**
 * A document's page at /w/:workspace/:doc (VAN-5017): the viewer inside the
 * app frame. The rail, the Spaces panel with the space's Docs tree, and the
 * top bar (the scope path, Docs, the document; its star and its link) sit
 * around a canvas that takes the rest of the window, where the app mounts
 * the viewer with its tools floating over it. A reader with no seat in the
 * hub (a guest link, an embed) keeps the viewer's own bare page (html.ts).
 */
import { claimsOfDoc, type DocClaims } from './rests.ts';
import { lastVisit } from './recent.ts';
import { shownDocument } from '../access/narrowing.ts';
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { RateLimiter } from '../ratelimit.ts';
import { requireWorkspace, workspaceBySlug } from '../authz.ts';
import { templateStanding, type TemplateStanding } from '../documents/page-templates.ts';
import { headVersion } from '../documents/repo.ts';
import { documentMovedTo, viewMovedTo } from '../identity/resolve.ts';
import { goneDocument, gonePage } from './gone-document.ts';
import { resolveFile } from './resolve.ts';
import { viewerHtml } from './html.ts';
import { sendPage } from './app-page.ts';
import { guideActs, sendGuide } from './guide-routes.ts';
import { guideFor } from '../guide/of.ts';
import { VIEW_AS_CSS, viewingBanner, type Viewing } from './view-as-banner.ts';

/** What the app mounts the viewer on: the document's file, and a theme the address asked for. */
export interface DocView {
  readonly file: string;
  readonly theme?: 'light' | 'dark';
  /** When the reader last opened it before now, so its notes mark what is new. */
  readonly since?: string;
  /** How it stands, when it is a page template (VAN-3046). */
  readonly template?: TemplateStanding;
  /** How its claims stand, when it holds some or one of its reasons moved (VAN-3221). */
  readonly claims?: DocClaims;
}

export function docRoutes(ctx: AppContext, viewing: (p: Principal, by: string) => Promise<Viewing>, guestLimiter: RateLimiter): Hono<HubEnv> {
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
    const [rows, since, claims] = await Promise.all([ctx.dbRead.query<{ on: boolean }>('select exists (select 1 from stars where user_id = $1 and document_id = $2) as on', [p.userId, document.id]), lastVisit(ctx, p.userId, 'doc', document.id), claimsOfDoc(ctx, p.orgId, document.id, `${here.slug}/${document.slug}`)]);
    const starredHere = Boolean(rows[0]?.on);
    const link = new URL(`/w/${file.split('/').map(encodeURIComponent).join('/')}`, ctx.config.PUBLIC_URL).toString();
    const theme = c.req.query('theme');
    // A guide opens as a guide (VAN-5098); ?as=document opens the document it is kept in.
    const guide = head && c.req.query('as') !== 'document' ? await guideFor(ctx, p, here.slug, document, head) : undefined;
    if (guide) return sendGuide(ctx, c, p, guide, view, { place: { kind: 'workspace', slug: here.slug }, node: 'docs', crumbs: [{ label: 'Docs', href: `/library?space=${encodeURIComponent(here.slug)}` }], actions: guideActs(ctx, guide, view, { on: starredHere, act: `star:${document.id}` }) });
    const template = head && /^template:/m.test(head.yaml) ? await templateStanding(ctx, p, await requireWorkspace(ctx.db, p, here.slug, 'viewer'), document) : undefined;
    ctx.log.debug('doc.render', { userId: p.userId, document: document.id, framed: true });
    return sendPage(ctx, c, {
      title: document.name,
      place: { kind: 'workspace', slug: here.slug },
      node: 'docs',
      recent: { kind: 'doc', id: document.id, label: document.name, title: document.name, href: `/w/${file.split('/').map(encodeURIComponent).join('/')}`, ...(document.form ? { form: document.form } : {}), space: here.slug, at: new Date().toISOString() },
      crumbs: [{ label: 'Docs', href: `/library?space=${encodeURIComponent(here.slug)}` }, { label: document.name }],
      actions: [
        { label: starredHere ? `Remove the star from ${document.name}` : `Star ${document.name}`, icon: 'star', pressed: starredHere, act: `star:${document.id}` },
        { label: 'Copy the link', icon: 'link', copy: link },
      ],
      view: { kind: 'doc', file, ...(theme === 'light' || theme === 'dark' ? { theme } : {}), ...(template ? { template } : {}), ...(since ? { since } : {}), ...(claims ? { claims } : {}) },
    });
  });
  return app;
}
