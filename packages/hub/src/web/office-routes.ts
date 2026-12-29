/**
 * Sprout's doors inside Microsoft's apps (VAN-5030 point 4, VAN-5028 point
 * 6): the pane in Word, PowerPoint, and Outlook, and the tab in Teams. For each, its
 * package, its page, and the last page of the window that signs a person
 * in to it. A door never sees the browser's session, so it opens a window
 * of its app's own on a `signed-in` page. That page passes the hub's own
 * sign-in, then hands the door a session of the person's, only to a page
 * on this hub's origin; the door carries it in its Authorization header
 * (auth/session.ts). Both doors draw the same page (`PANE_ENTRY`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { Hono, type Context } from 'hono';
import { DARK, VIEWPORT } from '@vantage/render';
import { MANIFEST_PATH, officeManifest, PANE_PATH, SIGN_IN_PATH } from '../../../office/src/manifest.ts';
import { OUTLOOK_MANIFEST_PATH, outlookManifest } from '../../../office/src/outlook.ts';
import { LABELS } from '../../../office/src/buttons.ts';
import { COMMANDS_PATH, SEND_PATH } from '../../../office/src/send.ts';
import { TEAMS_APP_PATH, TEAMS_ICONS, TEAMS_SIGN_IN_PATH, TEAMS_TAB_PATH, teamsManifest } from '../../../office/src/teams.ts';
import { newSession } from '../auth/session.ts';
import { readsMail } from '../day/read.ts';
import { switchedOn } from '../live/switches.ts';
import { OFFICE_READS_PATH, type OfficeReads } from './app-paths.ts';
import type { AppContext } from '../context.ts';
import { appBuild, scriptJson } from './app-shell.ts';
import type { HubEnv } from './env.ts';
import { escapeHtml } from './html.ts';
import { csp } from './middleware.ts';
import { HUB_VERSION } from '../version.ts';

/** Office's own script, which every add-in page loads from Microsoft. */
export const OFFICE_JS = 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js';
/** Teams' own script, pinned, from Microsoft's CDN. */
export const TEAMS_JS = 'https://res.cdn.office.net/teams-js/2.60.0/js/MicrosoftTeams.min.js';
/** The app's entry for the pane, as Vite names it in its manifest. */
export const PANE_ENTRY = 'src/office/main.tsx';
/** The app's entry for the panel behind Outlook's send button. */
export const SEND_ENTRY = 'src/office/send.tsx';
/** The app's entry for the unseen page an older Outlook runs that button from. */
export const COMMANDS_ENTRY = 'src/office/commands.ts';
/** Where Office on the web frames a pane: its own hosts, the new Outlook's among them. The desktop apps open the pane as a page of its own. */
const OFFICE_FRAMES = ['https://*.officeapps.live.com', 'https://*.office.com', 'https://*.microsoft365.com', 'https://*.sharepoint.com', 'https://*.office365.com', 'https://*.cloud.microsoft'];

/** Where Teams frames a tab: its own hosts, and Outlook's and the Microsoft 365 app's, which show a personal tab too. */
const TEAMS_FRAMES = ['https://teams.microsoft.com', 'https://*.teams.microsoft.com', 'https://*.cloud.microsoft', 'https://*.office.com', 'https://outlook.office.com', 'https://outlook.office365.com', 'https://*.skype.com'];

/** Where office.js fetches Microsoft's Ajax library in the apps that need it, Outlook for Mac among them; blocked, Office never reports ready. */
const MS_AJAX = 'https://ajax.aspnetcdn.com';

/** One door: the script its app gives, the other hosts that script loads more script from, and who may frame its page. */
interface Door {
  readonly script: string;
  readonly loads: readonly string[];
  readonly frames: readonly string[];
}
const OFFICE: Door = { script: OFFICE_JS, loads: [MS_AJAX], frames: OFFICE_FRAMES };
const TEAMS: Door = { script: TEAMS_JS, loads: [], frames: TEAMS_FRAMES };

/** The policy a door's page runs under: the hub's own, with its app's script and what that script loads, which may read its own files, and framed only by its app. */
export function paneCsp(nonce: string, door: Door = OFFICE): string {
  const from = new URL(door.script).origin;
  return csp(nonce, { embedIn: door.frames })
    .replace(`script-src 'self' 'nonce-${nonce}'`, [`script-src 'self' 'nonce-${nonce}'`, from, ...door.loads].join(' '))
    .replace("connect-src 'self'", `connect-src 'self' ${from}`);
}

/** The Teams app's icons, rendered beside the hub's own (assets/app). */
const ICON_DIR = join(import.meta.dir, '..', '..', 'assets', 'app');
const teamsIcons = (): Record<string, Uint8Array> => ({
  [TEAMS_ICONS.color]: new Uint8Array(readFileSync(join(ICON_DIR, 'icon-192.png'))),
  [TEAMS_ICONS.outline]: new Uint8Array(readFileSync(join(ICON_DIR, 'teams-outline.png'))),
});

/** What the dialog hands the pane: the person's session and its CSRF token. */
export interface PaneSignIn {
  readonly session: string;
  readonly csrf: string;
}

function page(o: { readonly door: Door; readonly title: string; readonly nonce: string; readonly head: string; readonly body: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${VIEWPORT}<title>${escapeHtml(o.title)}</title><script nonce="${o.nonce}" src="${o.door.script}"></script>${o.head}</head><body>${o.body}</body></html>`;
}

/** How each door's sign-in window hands back what it holds, to this hub's origin alone. */
const HAND_BACK = {
  office: (origin: string) => `Office.onReady(function(){Office.context.ui.messageParent(vtPane(),{targetOrigin:${JSON.stringify(origin)}});});`,
  teams: () => 'microsoftTeams.app.initialize().then(function(){microsoftTeams.authentication.notifySuccess(vtPane());});',
} as const;

export function officeRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const origin = new URL(ctx.config.PUBLIC_URL).origin;

  app.get(MANIFEST_PATH, (c) => c.body(officeManifest(ctx.config.PUBLIC_URL, HUB_VERSION), 200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-cache' }));
  app.get(OUTLOOK_MANIFEST_PATH, (c) => c.body(outlookManifest(ctx.config.PUBLIC_URL, HUB_VERSION), 200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-cache' }));
  app.get(TEAMS_APP_PATH, (c) => {
    const manifest = JSON.stringify(teamsManifest(ctx.config.PUBLIC_URL, HUB_VERSION, DARK.bg), null, 2);
    const zip = zipSync({ 'manifest.json': strToU8(manifest), ...teamsIcons() }, { level: 6 });
    return c.body(zip, 200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="sprout-teams.zip"', 'cache-control': 'no-cache' });
  });

  // A door's page holds nothing of anyone's: the app signs in once it runs.
  const pane = (c: Context<HubEnv>, door: Door, entry = PANE_ENTRY, title = 'Sprout') => {
    const nonce = c.get('nonce');
    const b = appBuild(entry);
    const head = `<script nonce="${nonce}" src="/telemetry.js?v=${HUB_VERSION}" data-version="${HUB_VERSION}"></script><link rel="stylesheet" href="/app.css?v=${HUB_VERSION}">${b.styles.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('')}`;
    const body = `<div id="root"></div><script nonce="${nonce}" type="module" src="${escapeHtml(b.script)}"></script>`;
    return c.html(page({ door, title, nonce, head, body }), 200, { 'content-security-policy': paneCsp(nonce, door) });
  };
  app.get(PANE_PATH, (c) => pane(c, OFFICE));
  app.get(SEND_PATH, (c) => pane(c, OFFICE, SEND_ENTRY, LABELS.send));
  // The send button's unseen page in an older Outlook: Office's script and the button's function, nothing of anyone's (VAN-5076).
  app.get(COMMANDS_PATH, (c) => {
    const nonce = c.get('nonce');
    const body = `<script nonce="${nonce}" type="module" src="${escapeHtml(appBuild(COMMANDS_ENTRY).script)}"></script>`;
    return c.html(page({ door: OFFICE, title: LABELS.send, nonce, head: '', body }), 200, { 'content-security-policy': paneCsp(nonce, OFFICE) });
  });
  app.get(TEAMS_TAB_PATH, (c) => pane(c, TEAMS));

  // A sign-in window's last page: it came through the hub's sign-in, so it knows the person, and hands their session to the door on this origin alone.
  const signedIn = async (c: Context<HubEnv>, door: Door, path: string, handBack: string) => {
    const nonce = c.get('nonce');
    const p = c.get('principal');
    if (!p || (p.via !== 'proxy' && p.via !== 'session' && p.via !== 'none')) {
      if (ctx.config.AUTH_MODE === 'oidc') return c.redirect(`/signin?return=${encodeURIComponent(path)}`);
      return c.html(page({ door, title: 'Sign in', nonce, head: '', body: '<p>Sign in to the hub in your browser, then try again.</p>' }), 401, { 'content-security-policy': paneCsp(nonce, door) });
    }
    const { sealed, csrf } = await newSession(ctx.config.SESSION_SECRET, p.userId);
    const handed: PaneSignIn = { session: sealed, csrf };
    ctx.log.info('office.signin', { userId: p.userId, door: path });
    const script = `function vtPane(){return JSON.stringify(JSON.parse(document.getElementById('vt-pane').textContent));}${handBack}`;
    const body = `<p>Signed in. You can close this window.</p><script type="application/json" id="vt-pane">${scriptJson(handed)}</script><script nonce="${nonce}">${script}</script>`;
    return c.html(page({ door, title: 'Signed in', nonce, head: '', body }), 200, { 'content-security-policy': paneCsp(nonce, door), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  };
  app.get(SIGN_IN_PATH, (c) => signedIn(c, OFFICE, SIGN_IN_PATH, HAND_BACK.office(origin)));
  app.get(TEAMS_SIGN_IN_PATH, (c) => signedIn(c, TEAMS, TEAMS_SIGN_IN_PATH, HAND_BACK.teams()));

  // What the reader's Sprout reads, so a new chat beside their mail offers only what works for them (VAN-5095).
  app.get(OFFICE_READS_PATH, async (c) => {
    const p = c.get('principal');
    if (!p) return c.json({ error: 'sign in' }, 401);
    const [mail, files] = await Promise.all([readsMail(ctx, p), switchedOn(ctx.dbRead, p.orgId, ctx.config.SPROUT_FILES_TEMPLATE)]);
    return c.json({ mail, files } satisfies OfficeReads, 200, { 'cache-control': 'no-store' });
  });

  return app;
}
