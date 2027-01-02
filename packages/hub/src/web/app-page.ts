/**
 * The hub's pages as one app (VAN-5026). Every signed-in page keeps its
 * route, its gate, and its data here on the server; what it answers is a
 * page model. The app moving between pages asks the same address for that
 * model as JSON. A browser opening the address gets the app's shell with the
 * model, and the frame's, already inside, so the first page draws with no
 * second request.
 */
import type { DeskCount } from './rail-badges.ts';
import type { Context } from 'hono';
import type { HubEnv } from './env.ts';
import { catalogFrames } from '../catalog/setting.ts';
import type { AppContext } from '../context.ts';
import type { View } from './views.ts';
import type { SettingsNavModel } from './settings-model.ts';
import { frameModel } from './frame-model.ts';
import { readerTheme } from '../theme.ts';
import { appShellHtml } from './app-shell.ts';
import { unauthorized } from '../http.ts';
import { PAGE_HEADER, RELEASE_HEADER } from './app-paths.ts';
import { HUB_VERSION } from '../version.ts';
import { pageShape } from './shapes.ts';
import { noteVisit } from './recent.ts';
import { csp } from './middleware.ts';
import { FILE_ICONS } from '../files/icons.ts';
import type { RecentThing } from './recent-model.ts';

export type FramePlace = { readonly kind: 'home' } | { readonly kind: 'service-desk' } | { readonly kind: 'library' } | { readonly kind: 'shared' } | { readonly kind: 'starred' } | { readonly kind: 'mentions' } | { readonly kind: 'inbox' } | { readonly kind: 'work' } | { readonly kind: 'goals' } | { readonly kind: 'map' } | { readonly kind: 'runs' } | { readonly kind: 'analytics' } | { readonly kind: 'workspace'; readonly slug: string } | { readonly kind: 'admin' } | { readonly kind: 'account' } | { readonly kind: 'other' };

/**
 * The row of the open space a page is: its Overview, a kind's work, its
 * records (or one registry's), its docs, or another of its parts by tab.
 * A page in a space that names none lights the space's own row.
 */
export type FrameNode = 'room' | 'work' | 'goals' | 'map' | `work:${string}` | 'records' | `records:${string}` | 'standard' | 'people' | 'docs' | 'activity' | 'jobs' | `part:${string}`;

/** One step of the breadcrumb; the last one is the page itself. A label shaped like a key draws as a key chip. */
export interface Crumb {
  readonly label: string;
  readonly href?: string;
}

/** One act in the top bar: an icon button, or the one primary act with its words. */
export interface PageAction {
  readonly label: string;
  readonly icon: string;
  readonly href?: string;
  /** Text a click copies, such as the page's link. */
  readonly copy?: string;
  readonly primary?: boolean;
  /** A toggle's state, such as a star: drawn as aria-pressed. */
  readonly pressed?: boolean;
  /** What the act does on the page, by name: `star:<document id>` stars a document. */
  readonly act?: string;
}

/** What a page answers: where it sits in the frame, and its view. */
export interface PageModel {
  readonly title: string;
  readonly place: FramePlace;
  /** The row of the open space this page is. */
  readonly node?: FrameNode;
  /** The breadcrumb after the scope path; by default the page's title alone. */
  readonly crumbs?: readonly Crumb[];
  /**
   * The page opens over the app, as Sprout does: its breadcrumb starts at
   * the page the reader came from, and its Close goes back there. This is
   * that page when the reader came from none the app drew.
   */
  readonly over?: Crumb;
  /** Up to three acts in the top bar. */
  readonly actions?: readonly PageAction[];
  /** What the reader searched for: the page is the Search place. */
  readonly query?: string;
  /** The Settings nav the page sits beside: every settings and admin page. */
  readonly settings?: SettingsNavModel;
  /** The page is one thing the reader opened: Recent keeps it, and the rail moves it to the top (VAN-5075 point 4). */
  readonly recent?: RecentThing;
  /** The shape of this page's data, as its release built it (shapes.ts): a page open since another release draws this one only while they match. */
  readonly shape?: string;
  readonly view: View;
}

/** Whether the app asked for the page's model rather than a browser for the page. */
export function wantsModel(c: Context<HubEnv>): boolean {
  return c.req.header(PAGE_HEADER) === '1';
}

/** Answers a page: its model to the app, or the shell with the model and the frame's inside to a browser. desk is the Desk's counts when the page read it already. */
export async function sendPage(ctx: AppContext, c: Context<HubEnv>, answer: PageModel, desk?: DeskCount): Promise<Response> {
  const shape = pageShape(answer.view.kind);
  const model: PageModel = shape ? { ...answer, shape } : answer;
  const headers = { [PAGE_HEADER]: '1', [RELEASE_HEADER]: HUB_VERSION, vary: PAGE_HEADER, 'cache-control': 'no-store' };
  const p = c.get('principal');
  // An admin viewing as someone only reads: their look leaves that person's Recent as it was. The page goes without waiting for the row.
  if (p && model.recent && !p.viewAs) void noteVisit(ctx, p.orgId, p.userId, model.recent.kind, model.recent.id).catch((err: unknown) => ctx.log.warn('recent.note.failed', { error: err as Error }));
  if (wantsModel(c)) return c.json(model, 200, headers);
  if (!p) throw unauthorized();
  const frame = await frameModel(ctx, p, c.get('csrf'), desk);
  const theme = readerTheme(p);
  // The app moves between pages under the policy of the page it opened at, so every page may show a file's preview and a form of the catalog's.
  return c.html(appShellHtml({ title: model.title, nonce: c.get('nonce'), ...(theme === 'light' || theme === 'dark' ? { theme } : {}), boot: { page: model, frame, ...(c.get('seen') !== undefined ? { seen: c.get('seen') } : {}) } }), 200, { vary: PAGE_HEADER, 'content-security-policy': csp(c.get('nonce'), { frames: [...ctx.config.SPROUT_FILES_PREVIEWS, ...catalogFrames(ctx.config)], images: [FILE_ICONS] }) });
}
