/**
 * The signed in frame every app page sits in (VAN-5017, amending VAN-5010):
 * the narrow rail (shell-rail.ts), the Spaces panel beside it
 * (shell-panel.ts), and the page under a top bar: the breadcrumb from the
 * scope path, up to three page actions, the search field that opens the
 * palette, and "+ New" that opens create. On a phone the rail gives way to
 * a bottom bar and the bar shows the parent and the page's name. One place
 * is "here": a rail place, or a row in the Spaces panel, never both.
 */
import { viewingBanner, type Viewing } from './view-as-banner.ts';
import { escapeHtml, page } from './html.ts';
import { ico, type IconName } from './icons.ts';
import type { ReaderTheme } from '../theme.ts';
import type { AgentSetup } from '../agents.ts';
import type { FavoriteState } from '../favorites/model.ts';
import { EMPTY_NAV, type ShellNav } from './shell-data.ts';
import { rail, railOf, tabBar } from './shell-rail.ts';
import { spacesPanel } from './shell-panel.ts';
import { FAVORITES_SCRIPT, FRAME_SCRIPT, HIDE_SCRIPT, SEND_JSON } from './shell-script.ts';
import { PALETTE_SCRIPT, paletteDialog } from './palette.ts';
import { CREATE_SCRIPT, createDialog, createSpaces } from './create.ts';
import { GRAMMAR_SCRIPT } from './grammar-script.ts';
import { FLOOR_CARD_SCRIPT } from './floor-card.ts';
import { PREFS_SCRIPT, shellPrefAttrs } from './prefs-script.ts';
import { timeZone } from '../day.ts';

export interface FrameWorkspace {
  readonly slug: string;
  readonly name: string;
  readonly count: number;
  /** A live tracker mirror wears its tracker's mark (VAN-3076). */
  readonly mirror?: boolean;
  /** The slug of the native workspace a mirror sits under; it is drawn nested there. */
  readonly sister?: string;
}

export type FramePlace = { readonly kind: 'home' } | { readonly kind: 'library' } | { readonly kind: 'shared' } | { readonly kind: 'starred' } | { readonly kind: 'mentions' } | { readonly kind: 'work' } | { readonly kind: 'runs' } | { readonly kind: 'analytics' } | { readonly kind: 'workspace'; readonly slug: string } | { readonly kind: 'admin' } | { readonly kind: 'account' } | { readonly kind: 'other' };

/**
 * The row of the open space a page is: its Room, a kind's work, its
 * records (or one registry's), its docs, or another of its parts by tab.
 * A page in a space that names none lights the space's own row.
 */
export type FrameNode = 'room' | 'work' | `work:${string}` | 'records' | `records:${string}` | 'standard' | 'docs' | `doc:${string}` | `part:${string}`;

/** One document of the open space, for the Docs tree in the Spaces panel; `doc:<slug>` lights it. */
export interface FrameDoc {
  readonly slug: string;
  readonly name: string;
  readonly icon: IconName;
}

/** One step of the breadcrumb; the last one is the page itself. A label shaped like a key draws as a key chip. */
export interface Crumb {
  readonly label: string;
  readonly href?: string;
}

/** One act in the top bar: an icon button, or the one primary act with its words. */
export interface PageAction {
  readonly label: string;
  readonly icon: IconName;
  readonly href?: string;
  /** Text a click copies, such as the page's link. */
  readonly copy?: string;
  readonly primary?: boolean;
  /** A toggle's state, such as a star: drawn as aria-pressed. */
  readonly pressed?: boolean;
  /** Data attributes a page script acts on (`star` becomes data-star). */
  readonly data?: Readonly<Record<string, string>>;
}

export interface FrameUser {
  readonly name: string;
  readonly email?: string;
  readonly signOut: boolean;
  readonly admin?: boolean;
  readonly makesWorkspaces?: boolean;
  readonly theme?: ReaderTheme;
  readonly favorites?: FavoriteState;
  readonly viewing?: Viewing;
  /** The reader's preferences, scope tree, and spaces, read once per request (shell-data.ts). */
  readonly shell?: ShellNav;
}

export interface FrameOptions {
  readonly title: string;
  readonly nonce: string;
  /** The session's CSRF token, for every script on the page that writes through the API. */
  readonly csrf?: string;
  readonly user: FrameUser;
  readonly workspaces: readonly FrameWorkspace[];
  readonly sharedCount: number;
  /** Documents the reader starred; Starred lists them when there is at least one. */
  readonly starredCount?: number;
  readonly place: FramePlace;
  /** The row of the open space this page is. */
  readonly node?: FrameNode;
  /** How a reader connects an agent to this hub. */
  readonly agents: AgentSetup;
  /** What the reader searched for: the page is the Search place, and the palette opens with it. */
  readonly query?: string;
  readonly body: string;
  /** The breadcrumb after the scope path; by default the page's title alone. */
  readonly crumbs?: readonly Crumb[];
  /** Up to three acts in the top bar. */
  readonly actions?: readonly PageAction[];
  /** The open space's documents: the Docs line opens into their tree. */
  readonly docs?: readonly FrameDoc[];
}

const KEY = /^[A-Z][A-Z0-9]*-[0-9A-Za-z]+$/;
const KIND = /^([A-Z][A-Z0-9]{1,11}) (.+)$/;

function stepHtml(c: Crumb, last: boolean): string {
  const kind = KIND.exec(c.label);
  const inner = KEY.test(c.label) ? `<span class="key">${escapeHtml(c.label)}</span>` : kind ? `<span class="key">${escapeHtml(kind[1]!)}</span> ${escapeHtml(kind[2]!)}` : escapeHtml(c.label);
  if (last) return `<b aria-current="page">${inner}</b>`;
  return c.href ? `<a href="${escapeHtml(c.href)}">${inner}</a>` : `<span>${inner}</span>`;
}

const SEP = ico('right', 12);

/** A page body may draw its own breadcrumb, as a pane does; on a whole page the frame lifts the first one into the bar. */
const LEADING_CRUMBS = /<nav class="crumbs" aria-label="Breadcrumb">([\s\S]*?)<\/nav>/;
const unescape = (s: string): string => s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();

/** The steps of a lifted breadcrumb, in order: each link and each named step; an outside link beside it is not a step. */
export function liftedCrumbs(inner: string): Crumb[] {
  const out: Crumb[] = [];
  for (const m of inner.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>|<span\b([^>]*)>([\s\S]*?)<\/span>/g)) {
    const attrs = m[1] ?? m[3] ?? '';
    if (/class="[^"]*\b(ap-out|sep)\b/.test(attrs)) continue;
    const label = unescape(m[2] ?? m[4] ?? '');
    if (!label || label === '›') continue;
    const href = m[1] !== undefined ? /href="([^"]*)"/.exec(attrs)?.[1] : undefined;
    out.push({ label, ...(href ? { href: unescape(href) } : {}) });
  }
  return out;
}

/** The scope path above the open space: the program or team it sits under, then the space; the page's own steps follow. */
function scopePath(o: FrameOptions, open: string | undefined): Crumb[] {
  if (!open) return [];
  const w = o.workspaces.find((x) => x.slug === open);
  if (!w) return [];
  const nav = o.user.shell ?? EMPTY_NAV;
  const s = nav.spaces[open];
  const up = nav.scopes.find((x) => x.id === (s?.program ?? s?.scope));
  const parent = up && up.name.toLowerCase() === w.name.toLowerCase() ? nav.scopes.find((x) => x.id === up.parent) : up;
  return [...(parent ? [{ label: parent.name }] : []), { label: w.name, href: `/w/${encodeURIComponent(w.slug)}` }];
}

/** The breadcrumb: the scope path, then the page's own steps without a repeat of the space. */
export function crumbsOf(o: FrameOptions, open: string | undefined): { list: Crumb[]; body: string } {
  const lifted = o.crumbs ? undefined : LEADING_CRUMBS.exec(o.body);
  const own = o.crumbs?.length ? [...o.crumbs] : lifted ? liftedCrumbs(lifted[1]!) : [{ label: o.title }];
  const path = scopePath(o, open);
  const space = path[path.length - 1];
  const rest = space && own[0]?.label === space.label ? own.slice(1) : own;
  const list = rest.length ? [...path, ...rest] : path.length ? path : own;
  return { list, body: lifted ? o.body.replace(LEADING_CRUMBS, '') : o.body };
}

function actionHtml(a: PageAction): string {
  if (a.primary) return a.href ? `<a class="btn primary sm" href="${escapeHtml(a.href)}">${ico(a.icon, 14)}${escapeHtml(a.label)}</a>` : `<button type="button" class="btn primary sm"${a.copy ? ` data-copy="${escapeHtml(a.copy)}"` : ''}>${ico(a.icon, 14)}${escapeHtml(a.label)}</button>`;
  const data = Object.entries(a.data ?? {}).map(([k, v]) => ` data-${escapeHtml(k)}="${escapeHtml(v)}"`).join('');
  const attrs = `aria-label="${escapeHtml(a.label)}" title="${escapeHtml(a.label)}"${a.pressed !== undefined ? ` aria-pressed="${a.pressed}"` : ''}${data}`;
  return a.href ? `<a class="ib" href="${escapeHtml(a.href)}" ${attrs}>${ico(a.icon, 16)}</a>` : `<button type="button" class="ib" ${attrs}${a.copy ? ` data-copy="${escapeHtml(a.copy)}"` : ''}>${ico(a.icon, 16)}</button>`;
}

/** The top bar: the breadcrumb (on a phone, the parent and the page's name), the page's acts, search, and "+ New". */
function topBar(o: FrameOptions, list: readonly Crumb[], creates: boolean): string {
  const crumb = list.map((c, i) => stepHtml(c, i === list.length - 1)).join(SEP);
  const parent = list.length > 1 ? list[list.length - 2]! : undefined;
  const phone = `<div class="crumb-ph">${parent?.href ? `<a href="${escapeHtml(parent.href)}">${ico('left', 14)}<span>${escapeHtml(parent.label)}</span></a>` : ''}${stepHtml(list[list.length - 1]!, true)}</div>`;
  const acts = (o.actions ?? []).slice(0, 3).map(actionHtml).join('');
  const settings = o.place.kind === 'account' || o.place.kind === 'admin';
  return `<header class="topbar"><nav class="crumb" aria-label="Breadcrumb">${crumb}</nav>${phone}<span class="sp"></span>${acts ? `<div class="acts">${acts}</div>` : ''}<button type="button" class="kbtn" data-palette aria-haspopup="dialog">${ico('search', 14)}<span class="sp">Search or run a command</span><kbd>⌘K</kbd></button>${creates && !settings ? `<button type="button" class="btn newbtn" data-create aria-label="New, C">${ico('plus', 14)}<span>New</span><kbd>C</kbd></button>` : ''}</header>`;
}

export function appPage(o: FrameOptions, script = ''): string {
  const nav = o.user.shell ?? EMPTY_NAV;
  const open = o.place.kind === 'workspace' ? o.place.slug : undefined;
  const here = railOf(o.place, o.query !== undefined);
  const node = here ? undefined : o.node;
  const panelOpen = nav.prefs['spaces.open'];
  const { list, body } = crumbsOf(o, open);
  const create = createDialog(createSpaces(o.workspaces, nav.spaces, open));
  const theme = o.user.theme === 'light' || o.user.theme === 'dark' ? o.user.theme : undefined;
  const html = `<div class="shell${panelOpen ? ' panel-open' : ''}"${shellPrefAttrs(nav.prefs, timeZone())}>${rail(o, here, panelOpen)}${spacesPanel(o, here ? undefined : open, node)}<div class="main">${o.csrf ? `<meta name="csrf" content="${escapeHtml(o.csrf)}">` : ''}${o.user.viewing ? viewingBanner(o.user.viewing) : ''}${topBar(o, list, create !== '')}<main class="wrap" id="main">${body}</main></div></div>${tabBar(here, open !== undefined && !here, nav.badges)}${paletteDialog(o.query ?? '')}${create}`;
  return page(o.title, html, o.nonce, SEND_JSON + FRAME_SCRIPT + HIDE_SCRIPT + GRAMMAR_SCRIPT + FLOOR_CARD_SCRIPT + PREFS_SCRIPT + PALETTE_SCRIPT + (create ? CREATE_SCRIPT : '') + (o.user.favorites ? FAVORITES_SCRIPT : '') + script, theme);
}
