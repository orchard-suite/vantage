/**
 * Sprout beside the pages of another Orchard app (VAN-5030, ORC-0063): the
 * hub's own chat, drawn in a frame at the side of that app's page. The
 * hub's settings name the apps (`MEMBER_ORIGINS`); no other site may frame
 * the panel, and the panel hears no other. The panel holds nothing of
 * anyone's: it runs on the browser's sign-in to the hub, which the browser
 * sends it because the apps sit under one domain. With no sign-in it opens
 * a small window on the last page here, which passes the hub's own sign-in
 * and tells the panel.
 */
import { Hono } from 'hono';
import { VIEWPORT } from '@vantage/render';
import { catalogFrames } from '../catalog/setting.ts';
import type { AppContext } from '../context.ts';
import { FILE_ICONS } from '../files/icons.ts';
import { notFound, unauthorized } from '../http.ts';
import { besideFor } from '../sprout/beside.ts';
import { HUB_VERSION } from '../version.ts';
import { BESIDE_API, BESIDE_MEMBERS, BESIDE_PAGE, BESIDE_SIGNED_IN, SIGNED_IN_CHANNEL } from './app-paths.ts';
import { appBuild, scriptJson } from './app-shell.ts';
import type { HubEnv } from './env.ts';
import { escapeHtml } from './html.ts';
import { csp } from './middleware.ts';

/** The app's entry for the panel, as Vite names it in its manifest. */
export const BESIDE_ENTRY = 'src/beside/main.tsx';

const page = (title: string, head: string, body: string): string => `<!doctype html><html lang="en"><head><meta charset="utf-8">${VIEWPORT}<title>${escapeHtml(title)}</title>${head}</head><body>${body}</body></html>`;

export function besideRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const members = ctx.config.MEMBER_ORIGINS;

  app.get(BESIDE_PAGE, (c) => {
    if (!members.length) throw notFound('page');
    const nonce = c.get('nonce');
    const b = appBuild(BESIDE_ENTRY);
    const head = `<script nonce="${nonce}" src="/telemetry.js?v=${HUB_VERSION}" data-version="${HUB_VERSION}"></script><link rel="stylesheet" href="/app.css?v=${HUB_VERSION}">${b.styles.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('')}`;
    const body = `<div id="root"></div><script type="application/json" id="${BESIDE_MEMBERS}">${scriptJson(members)}</script><script nonce="${nonce}" type="module" src="${escapeHtml(b.script)}"></script>`;
    return c.html(page('Sprout', head, body), 200, { 'content-security-policy': csp(nonce, { embedIn: members, frames: [...ctx.config.SPROUT_FILES_PREVIEWS, ...catalogFrames(ctx.config)], images: [FILE_ICONS] }) });
  });

  // The sign-in window's last page: it came through the hub's own sign-in, so the browser holds it now, and the panel looks again.
  app.get(BESIDE_SIGNED_IN, (c) => {
    const p = c.get('principal');
    if (!p) {
      if (ctx.config.AUTH_MODE === 'oidc') return c.redirect(`/signin?return=${encodeURIComponent(BESIDE_SIGNED_IN)}`);
      return c.html(page('Sign in', '', '<p>Sign in to the hub in your browser, then try again.</p>'), 401);
    }
    const script = `new BroadcastChannel(${JSON.stringify(SIGNED_IN_CHANNEL)}).postMessage(1);window.close();`;
    return c.html(page('Signed in', '', `<p>Signed in. You can close this window.</p><script nonce="${c.get('nonce')}">${script}</script>`), 200, { 'cache-control': 'no-store' });
  });

  app.get(BESIDE_API, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const origin = c.req.header('origin');
    const heard = origin !== undefined && members.includes(origin);
    return c.json(await besideFor(ctx, p), 200, { 'cache-control': 'no-store', vary: 'origin', ...(heard ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } : {}) });
  });

  return app;
}
