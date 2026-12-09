/**
 * Sprout's pane inside Word and PowerPoint (VAN-5030 point 4, VAN-5028
 * point 6): the add-in's manifest, the pane's page, and the last page of
 * the dialog that signs a person in to it. The pane never sees the
 * browser's session, so it opens a dialog of the Office app's own on
 * `/office/signed-in`. That page passes the hub's own sign-in, then hands
 * the pane a session of the person's, only to a page on this hub's origin;
 * the pane carries it in its Authorization header (auth/session.ts).
 */
import { Hono } from 'hono';
import { VIEWPORT } from '@vantage/render';
import { MANIFEST_PATH, officeManifest, PANE_PATH, SIGN_IN_PATH } from '../../../office/src/manifest.ts';
import { newSession } from '../auth/session.ts';
import type { AppContext } from '../context.ts';
import { appBuild, scriptJson } from './app-shell.ts';
import type { HubEnv } from './env.ts';
import { escapeHtml } from './html.ts';
import { csp } from './middleware.ts';
import { HUB_VERSION } from '../version.ts';

/** Office's own script, which every add-in page loads from Microsoft. */
export const OFFICE_JS = 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js';
/** The app's entry for the pane, as Vite names it in its manifest. */
export const PANE_ENTRY = 'src/office/main.tsx';
/** Where Office on the web frames a pane: its own hosts. The desktop apps open the pane as a page of its own. */
const OFFICE_FRAMES = ['https://*.officeapps.live.com', 'https://*.office.com', 'https://*.microsoft365.com', 'https://*.sharepoint.com', 'https://*.office365.com'];

/** The policy an add-in page runs under: the hub's own, with Office's script, and framed only by Office. */
export function paneCsp(nonce: string): string {
  return csp(nonce, { embedIn: OFFICE_FRAMES }).replace(`script-src 'self' 'nonce-${nonce}'`, `script-src 'self' 'nonce-${nonce}' https://appsforoffice.microsoft.com`);
}

/** What the dialog hands the pane: the person's session and its CSRF token. */
export interface PaneSignIn {
  readonly session: string;
  readonly csrf: string;
}

function page(o: { readonly title: string; readonly nonce: string; readonly head: string; readonly body: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${VIEWPORT}<title>${escapeHtml(o.title)}</title><script nonce="${o.nonce}" src="${OFFICE_JS}"></script>${o.head}</head><body>${o.body}</body></html>`;
}

export function officeRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const origin = new URL(ctx.config.PUBLIC_URL).origin;

  app.get(MANIFEST_PATH, (c) => c.body(officeManifest(ctx.config.PUBLIC_URL, HUB_VERSION), 200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-cache' }));

  // The pane's page holds nothing of anyone's: the app signs in once it runs.
  app.get(PANE_PATH, (c) => {
    const nonce = c.get('nonce');
    const b = appBuild(PANE_ENTRY);
    const head = `<script nonce="${nonce}" src="/telemetry.js?v=${HUB_VERSION}" data-version="${HUB_VERSION}"></script><link rel="stylesheet" href="/app.css?v=${HUB_VERSION}">${b.styles.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('')}`;
    const body = `<div id="root"></div><script nonce="${nonce}" type="module" src="${escapeHtml(b.script)}"></script>`;
    return c.html(page({ title: 'Sprout', nonce, head, body }), 200, { 'content-security-policy': paneCsp(nonce) });
  });

  // The dialog's last page: it came through the hub's sign-in, so it knows the person, and hands their session to the pane on this origin alone.
  app.get(SIGN_IN_PATH, async (c) => {
    const nonce = c.get('nonce');
    const p = c.get('principal');
    if (!p || (p.via !== 'proxy' && p.via !== 'session' && p.via !== 'none')) {
      if (ctx.config.AUTH_MODE === 'oidc') return c.redirect(`/signin?return=${encodeURIComponent(SIGN_IN_PATH)}`);
      return c.html(page({ title: 'Sign in', nonce, head: '', body: '<p>Sign in to the hub in your browser, then try again.</p>' }), 401, { 'content-security-policy': paneCsp(nonce) });
    }
    const { sealed, csrf } = await newSession(ctx.config.SESSION_SECRET, p.userId);
    const handed: PaneSignIn = { session: sealed, csrf };
    ctx.log.info('office.signin', { userId: p.userId });
    const script = `Office.onReady(function(){Office.context.ui.messageParent(JSON.stringify(JSON.parse(document.getElementById('vt-pane').textContent)),{targetOrigin:${JSON.stringify(origin)}});});`;
    const body = `<p>Signed in. You can close this window.</p><script type="application/json" id="vt-pane">${scriptJson(handed)}</script><script nonce="${nonce}">${script}</script>`;
    return c.html(page({ title: 'Signed in', nonce, head: '', body }), 200, { 'content-security-policy': paneCsp(nonce), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  });

  return app;
}
