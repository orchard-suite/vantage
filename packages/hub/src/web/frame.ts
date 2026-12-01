/**
 * The signed in frame every app page sits in (VAN-5010): a sidebar on the
 * shell with search on Cmd K, the reader's own places (the Inbox, their
 * work, starred, shared), the admin page for admins, Favorites (VAN-5012:
 * the reader's own and the organization's pins), and every space, a
 * favorite in both, the open one as a tree of its parts; how to connect an agent folds at its
 * foot above the reader's own menu (their account and tokens, the API, the
 * look they picked, sign out, and the release the hub runs). People who may
 * make team workspaces get the form for one there. The page sits in an
 * inset panel under a breadcrumb bar. On a phone a floating tab bar
 * carries the reader's places and search, and its Spaces tab opens the
 * sidebar as a drawer.
 */
import { viewingBanner, type Viewing } from './view-as-banner.ts';
import { escapeHtml, page } from './html.ts';
import { LOCKUP } from './look.ts';
import { ico, type IconName } from './icons.ts';
import { HUB_VERSION } from '../version.ts';
import { READER_THEMES, type ReaderTheme } from '../theme.ts';
import type { AgentSetup } from '../agents.ts';
import { agentBox } from './agent-box.ts';
import { named } from './marks.ts';
import { nameOf } from './people.ts';
import { favoriteList, type Favorite, type FavoriteState } from '../favorites/model.ts';

export interface FrameWorkspace {
  readonly slug: string;
  readonly name: string;
  readonly count: number;
  /** A live tracker mirror wears its tracker's mark (VAN-3076). */
  readonly mirror?: boolean;
  /** The slug of the native workspace a mirror sits under; it is drawn nested there. */
  readonly sister?: string;
}

/** The spaces in sidebar order: each mirror right under its sister, and one whose sister the reader cannot see at the top level. */
export function nestedSpaces(list: readonly FrameWorkspace[]): { readonly w: FrameWorkspace; readonly nested: boolean }[] {
  const shown = new Set(list.map((w) => w.slug));
  const under = (slug: string): FrameWorkspace[] => list.filter((w) => w.sister === slug);
  return list.filter((w) => !w.sister || !shown.has(w.sister)).flatMap((w) => [{ w, nested: false }, ...under(w.slug).map((x) => ({ w: x, nested: true }))]);
}

export type FramePlace = { readonly kind: 'home' } | { readonly kind: 'library' } | { readonly kind: 'shared' } | { readonly kind: 'starred' } | { readonly kind: 'mentions' } | { readonly kind: 'work' } | { readonly kind: 'runs' } | { readonly kind: 'analytics' } | { readonly kind: 'workspace'; readonly slug: string } | { readonly kind: 'admin' } | { readonly kind: 'account' } | { readonly kind: 'other' };

/** One step of the breadcrumb bar; the last one is the page itself. */
export interface Crumb {
  readonly label: string;
  readonly href?: string;
}

/** One part of the open space, drawn under it in the sidebar. */
export interface SpaceLink {
  readonly label: string;
  readonly href: string;
  readonly icon: IconName;
  readonly count?: number;
  readonly current?: boolean;
}

export interface FrameOptions {
  readonly title: string;
  readonly nonce: string;
  /** The session's CSRF token, for every script on the page that writes through the API. */
  readonly csrf?: string;
  /** Admins also get the Admin link in the sidebar; people who may make team workspaces get the form for one. */
  readonly user: { readonly name: string; readonly email?: string; readonly signOut: boolean; readonly admin?: boolean; readonly makesWorkspaces?: boolean; readonly theme?: ReaderTheme; readonly favorites?: FavoriteState; readonly viewing?: Viewing };
  readonly workspaces: readonly FrameWorkspace[];
  readonly sharedCount: number;
  /** Diagrams the reader starred; the Starred link shows when there is at least one, or while it is open. */
  readonly starredCount?: number;
  readonly place: FramePlace;
  /** How a reader connects an agent to this hub. */
  readonly agents: AgentSetup;
  readonly query?: string;
  /** Where Import in the top bar goes: the reader's own space, when they may write there. */
  readonly importHref?: string;
  /** Where New diagram in the top bar goes; absent when the reader can write nowhere. */
  readonly newHref?: string;
  readonly body: string;
  /** The breadcrumb; by default the page's title alone. */
  readonly crumbs?: readonly Crumb[];
  /** The parts of the open space, under its name in the sidebar. */
  readonly spaceNav?: readonly SpaceLink[];
}

/** Families a name may wear: everything but red, which reads as an error in chrome. */
const WEARABLE = ['amber', 'violet', 'emerald', 'teal', 'blue', 'pink', 'slate'] as const;

/** A stable family for a name, so a person or a workspace keeps its color everywhere. */
export function familyFor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return WEARABLE[h % WEARABLE.length]!;
}

/** Up to two initials: "Ada Example" is AE, "local-developer" is LD. */
export function initials(name: string): string {
  const words = name.split(/[\s._@-]+/).filter(Boolean);
  const letters = (words.length > 1 ? [words[0]!, words[1]!] : [name]).map((w) => w[0] ?? '');
  return (words.length > 1 ? letters.join('') : name.slice(0, 2)).toUpperCase();
}

/** Each space's two letters, none alike: its words' initials, else its first and last word's, else its first letter and a later one. */
export function monograms(spaces: readonly { readonly slug: string; readonly name: string }[]): ReadonlyMap<string, string> {
  const taken = new Set<string>();
  const out = new Map<string, string>();
  for (const s of spaces) {
    const words = s.name.split(/[\s._@-]+/).filter(Boolean);
    const letters = s.name.replace(/[^\p{L}\p{N}]/gu, '');
    const tries = [initials(s.name), words.length > 2 ? `${words[0]![0]}${words[words.length - 1]![0]}` : '', ...[...letters.slice(1)].map((c) => `${letters[0]}${c}`)].map((t) => t.toUpperCase()).filter((t) => t.length === 2);
    const pick = tries.find((t) => !taken.has(t)) ?? initials(s.name);
    taken.add(pick);
    out.set(s.slug, pick);
  }
  return out;
}

export function avatar(raw: string, extra = ''): string {
  const name = nameOf(raw);
  return `<span class="avatar fam-${familyFor(name)}${extra ? ` ${extra}` : ''}" title="${escapeHtml(name)}">${escapeHtml(initials(name))}</span>`;
}

const cur = (on: boolean): string => (on ? ' aria-current="page"' : '');

const THEME_LABEL: Record<ReaderTheme, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };
const THEME_ICON = { system: 'monitor', light: 'sun', dark: 'moon' } as const;

/** Auto, Light, Dark: the look the reader picked, for every hub page and every diagram they open. */
function themePick(theme: ReaderTheme): string {
  const buttons = READER_THEMES.map((t) => `<button type="button" data-theme-pick="${t}" aria-pressed="${t === theme}" title="${t === 'system' ? 'Follow your system setting' : `Always ${t}`}">${ico(THEME_ICON[t], 14)}${THEME_LABEL[t]}</button>`).join('');
  return `<div class="seg theme-pick" role="group" aria-label="Look">${buttons}</div>`;
}

/** The reader at the sidebar's foot; everything about them opens above it: their account and tokens, the look, sign out, and the release. */
function meMenu(o: FrameOptions): string {
  const u = o.user;
  const out = u.signOut ? `<div role="separator"></div><a role="menuitem" href="/auth/logout">${ico('out', 15)}Sign out</a>` : '';
  return `<details class="me-menu"><summary class="me" aria-label="${escapeHtml(u.name)}: your account, look, and sign out">${avatar(u.name)}<span class="who"><b title="${escapeHtml(u.name)}">${escapeHtml(named(u.name))}</b>${u.email && u.email !== u.name ? `<span>${escapeHtml(u.email)}</span>` : ''}</span>${ico('updown', 14)}</summary>
<div class="menu me-pop" role="menu" aria-label="You"><a role="menuitem" href="/account"${cur(o.place.kind === 'account')}>${ico('user', 15)}Account and tokens</a><a role="menuitem" href="/api">${ico('book', 15)}API</a>${u.admin ? `<a role="menuitem" href="/admin/access" title="See the hub as someone else sees it, read-only">${ico('users', 15)}View as someone</a>` : ''}<div role="separator"></div><div class="me-look" role="group" aria-label="Look"><span class="caps">Look</span>${themePick(u.theme ?? 'system')}</div>${out}<p class="release" title="The release this hub runs">Vantage ${escapeHtml(HUB_VERSION)}</p></div></details>`;
}

function spaceTree(links: readonly SpaceLink[]): string {
  return `<div class="tree">${links.map((l) => `<a href="${escapeHtml(l.href)}"${cur(l.current ?? false)}>${ico(l.icon, 14)}<span class="label">${escapeHtml(l.label)}</span>${l.count !== undefined ? `<span class="n">${l.count}</span>` : ''}</a>`).join('')}</div>`;
}

/** A space's link: its monogram and name, a mirror's tracker mark, current when it is the open space and none of its parts is. */
function spaceLink(o: FrameOptions, w: FrameWorkspace, open: string | undefined, marks: ReadonlyMap<string, string>, nested = false): string {
  return `<a href="/w/${encodeURIComponent(w.slug)}"${nested ? ' class="nested"' : ''}${cur(open === w.slug && !o.spaceNav?.some((l) => l.current))}><span class="ws-tile fam-${familyFor(w.slug)}" aria-hidden="true">${escapeHtml(marks.get(w.slug) ?? '')}</span><span class="label">${escapeHtml(w.name)}</span>${w.mirror ? `<span class="src-mark" title="A live mirror of a Jira project" role="img" aria-label="Live Jira mirror">${ico('jira', 14)}</span>` : ''}</a>`;
}

type FavMark = Pick<Favorite, 'pinned' | 'removable'>;

const STAR_LABEL = { add: 'Add {} to favorites', remove: 'Remove {} from favorites', hide: 'Hide {} from your favorites', unhide: 'Show {} in your favorites again' } as const;

/** The act beside a space: a star, pressed when it is a favorite; a pin mark for one the organization pins, a button only when the reader may hide it. */
function starButton(slug: string, name: string, fav: FavMark | undefined, hidden: boolean): string {
  if (fav?.pinned && !fav.removable) return `<span class="sp-act sp-pin" title="Pinned for everyone">${ico('pin', 14)}</span>`;
  const what = fav?.pinned ? 'hide' : hidden ? 'unhide' : fav ? 'remove' : 'add';
  const label = escapeHtml(STAR_LABEL[what].replace('{}', name));
  return `<button type="button" class="sp-act sp-star" data-fav-act="${what}" data-fav-slug="${escapeHtml(slug)}" aria-pressed="${fav !== undefined}" aria-label="${label}" title="${label}">${ico(fav?.pinned || hidden ? 'pin' : 'star', 14)}</button>`;
}

/** Favorites above Spaces (VAN-5012): the reader's own, dragged or moved with Alt and an arrow to order them, and the organization's pins. */
function favoritesSection(o: FrameOptions, open: string | undefined, marks: ReadonlyMap<string, string>): { html: string; marks: Map<string, FavMark> } {
  const state = o.user.favorites;
  const favMarks = new Map<string, FavMark>();
  if (!state) return { html: '', marks: favMarks };
  const bySlug = new Map(o.workspaces.map((w) => [w.slug, w]));
  const list = favoriteList(state, new Set(bySlug.keys()));
  for (const f of list) favMarks.set(f.slug, f);
  const rows = list
    .map((f) => {
      const w = bySlug.get(f.slug)!;
      return `<div class="side-row" data-fav="${escapeHtml(f.slug)}"${f.pinned ? ' data-pinned' : ' data-own draggable="true"'}>${spaceLink(o, w, open, marks)}${starButton(f.slug, w.name, f, false)}</div>`;
    })
    .join('');
  const hidden = escapeHtml(state.setting.hideable ? state.own.hidden.join(' ') : '');
  const body = rows ? `<nav class="nav" aria-label="Favorites" data-favorites data-hidden="${hidden}">${rows}</nav>` : `<p class="side-hint" data-favorites data-hidden="${hidden}">Star a space below to keep it here.</p>`;
  return { html: `<div class="side-sec"><span class="caps">Favorites</span>${body}</div>`, marks: favMarks };
}

function sidebar(o: FrameOptions): string {
  const open = o.place.kind === 'workspace' ? o.place.slug : undefined;
  const marks = monograms(o.workspaces);
  const favs = favoritesSection(o, open, marks);
  const hidden = new Set(o.user.favorites?.setting.hideable ? o.user.favorites.own.hidden : []);
  const spaces = nestedSpaces(o.workspaces)
    .map(({ w, nested }) => {
      const link = spaceLink(o, w, open, marks, nested);
      const row = o.user.favorites ? `<div class="side-row">${link}${starButton(w.slug, w.name, favs.marks.get(w.slug), hidden.has(w.slug))}</div>` : link;
      return `${row}${open === w.slug && o.spaceNav?.length ? spaceTree(o.spaceNav) : ''}`;
    })
    .join('');
  const make = o.user.makesWorkspaces
    ? `<details class="new-ws"><summary>${ico('plus', 15)}<span class="label">New team workspace</span></summary><form data-new-workspace><label class="sr-only" for="new-ws-name">Workspace name</label><input class="field" id="new-ws-name" name="name" maxlength="200" placeholder="Workspace name" autocomplete="off" required><p class="f-hint">You own it. Invite people next.</p><p class="f-hint bad" role="alert" hidden></p><button class="btn primary sm">Make it</button></form></details>`
    : '';
  const starred = o.starredCount || o.place.kind === 'starred' ? `<a href="/?show=starred"${cur(o.place.kind === 'starred')}>${ico('star')}<span class="label">Starred</span><span class="n" data-starred-count>${o.starredCount ?? 0}</span></a>` : '';
  const shared = o.sharedCount || o.place.kind === 'shared' ? `<a href="/?show=shared"${cur(o.place.kind === 'shared')}>${ico('users')}<span class="label">Shared with you</span><span class="n">${o.sharedCount}</span></a>` : '';
  return `<aside class="side" id="side" aria-label="Main">
<div class="side-top"><a class="brand" href="/">${LOCKUP}</a><button class="btn ghost sm icon side-close" type="button" data-nav="close" aria-label="Close the menu">${ico('close', 15)}</button></div>
<button class="jump" type="button" data-cmdk aria-haspopup="dialog">${ico('search', 14)}<span>Search or jump to</span><kbd>⌘K</kbd></button>
<nav class="nav" aria-label="Your places"><a href="/"${cur(o.place.kind === 'home')}>${ico('inbox')}<span class="label">Inbox</span></a><a href="/work"${cur(o.place.kind === 'work')}>${ico('check')}<span class="label">My work</span></a><a href="/runs/~"${cur(o.place.kind === 'runs')}>${ico('play')}<span class="label">Runs</span></a><a href="/analytics/~"${cur(o.place.kind === 'analytics')}>${ico('chart')}<span class="label">Analytics</span></a><a href="/?show=mentions"${cur(o.place.kind === 'mentions')}>${ico('at')}<span class="label">Mentions</span></a><a href="/?show=all"${cur(o.place.kind === 'library')}>${ico('grid')}<span class="label">All documents</span></a>${starred}${shared}${o.user.admin ? `<a href="/admin"${cur(o.place.kind === 'admin')}>${ico('layers')}<span class="label">Admin</span></a>` : ''}</nav>
${favs.html}${spaces || make ? `<div class="side-sec"><span class="caps">Spaces</span>${spaces ? `<nav class="nav" aria-label="Spaces">${spaces}</nav>` : ''}${make}</div>` : ''}
<details class="agent-pop"><summary>${ico('code', 15)}<span class="label">Connect an agent</span>${ico('chevron', 14)}</summary>${agentBox(o.agents)}</details>
${meMenu(o)}
</aside>`;
}

/** The reader's menu closes on a click outside it and on Escape; focus search on "/", copy buttons that say they copied, the new team workspace form, and the phone drawer: the menu button, the scrim, and Escape. */
const FRAME_SCRIPT = `document.addEventListener('click',function(e){var m=document.querySelector('details.me-menu[open]');if(m&&!m.contains(e.target))m.open=false});
document.addEventListener('keydown',function(e){var m=document.querySelector('details.me-menu[open]');if(e.key==='Escape'&&m){m.open=false;m.querySelector('summary').focus()}});
(function(){var d=document.getElementById('cmdk');if(!d)return;function show(){if(!d.open)d.showModal();var q=d.querySelector('input[name=q]');q.focus();q.select()}\ndocument.addEventListener('keydown',function(e){var k=(e.key==='k'||e.key==='K')&&(e.metaKey||e.ctrlKey);if(k){e.preventDefault();show();return}if(e.key!=='/'||e.metaKey||e.ctrlKey||e.altKey)return;var t=e.target;if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))return;e.preventDefault();show()});\ndocument.addEventListener('click',function(e){if(e.target===d){d.close();return}if(e.target.closest('[data-cmdk]'))show()})})();
document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(!b||!navigator.clipboard)return;navigator.clipboard.writeText(b.getAttribute('data-copy')).then(function(){var l=b.getAttribute('aria-label');b.setAttribute('aria-label','Copied');b.classList.add('soft');setTimeout(function(){b.setAttribute('aria-label',l);b.classList.remove('soft')},1600)})});
document.addEventListener('submit',function(e){var f=e.target.closest('form[data-new-workspace]');if(!f)return;e.preventDefault();var go=f.querySelector('button'),say=f.querySelector('[role=alert]'),m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'};if(m)h['x-csrf-token']=m.content;go.disabled=true;say.hidden=true;
fetch('/api/v1/workspaces',{method:'POST',headers:h,credentials:'same-origin',body:JSON.stringify({name:f.querySelector('input[name=name]').value.trim()})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'That did not work.');location.href='/w/'+encodeURIComponent(j.slug)+'?tab=members'})}).catch(function(x){say.textContent=x.message;say.hidden=false;go.disabled=false})});
(function(){var app=document.querySelector('.app'),opens=document.querySelectorAll('[data-nav=open]'),last=null;if(!app||!opens.length)return;function set(on,by){app.classList.toggle('nav-open',on);opens.forEach(function(b){b.setAttribute('aria-expanded',String(on))});if(on){last=by||opens[0];var c=app.querySelector('.side [aria-current]')||app.querySelector('.side a');if(c)c.focus()}else if(last)last.focus()}
document.addEventListener('click',function(e){var t=e.target.closest('[data-nav]');if(t)set(t.getAttribute('data-nav')==='open',t)});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&app.classList.contains('nav-open'))set(false)})})();
document.addEventListener('click',function(e){var b=e.target.closest('[data-theme-pick]');if(!b)return;var t=b.getAttribute('data-theme-pick'),r=document.documentElement,was=r.getAttribute('data-theme'),m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'};if(m)h['x-csrf-token']=m.content;
function show(v){if(v==='light'||v==='dark')r.setAttribute('data-theme',v);else r.removeAttribute('data-theme');document.querySelectorAll('[data-theme-pick]').forEach(function(x){x.setAttribute('aria-pressed',String(x.getAttribute('data-theme-pick')===(v||'system')))})}
show(t);fetch('/api/v1/me/theme',{method:'PUT',headers:h,credentials:'same-origin',body:JSON.stringify({theme:t})}).then(function(r){if(!r.ok)throw 0}).catch(function(){show(was)})});`;

/** Favorites (VAN-5012): a star adds, removes, hides, or shows a space again, and the page draws the new lists; the reader's own favorites are dragged, or moved with Alt and an arrow, and their order is saved. */
const FAVORITES_SCRIPT = `(function(){function send(mine,hidden){var m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'},b={mine:mine};if(m)h['x-csrf-token']=m.content;if(hidden)b.hidden=hidden;return fetch('/api/v1/me/favorites',{method:'PUT',headers:h,credentials:'same-origin',body:JSON.stringify(b)}).then(function(r){if(!r.ok)throw 0})}
function mine(){return Array.prototype.map.call(document.querySelectorAll('[data-favorites] [data-own]'),function(x){return x.getAttribute('data-fav')})}
function hidden(){var f=document.querySelector('[data-favorites]'),v=f?f.getAttribute('data-hidden'):'';return v?v.split(' '):[]}
document.addEventListener('click',function(e){var b=e.target.closest('[data-fav-act]');if(!b)return;e.preventDefault();var s=b.getAttribute('data-fav-slug'),a=b.getAttribute('data-fav-act'),m=mine(),h=hidden();
if(a==='add')m.push(s);else if(a==='remove')m=m.filter(function(x){return x!==s});else if(a==='hide')h.push(s);else h=h.filter(function(x){return x!==s});
b.disabled=true;send(m,a==='hide'||a==='unhide'?h:null).then(function(){location.reload()}).catch(function(){b.disabled=false})});
var nav=document.querySelector('nav[data-favorites]'),drag=null;if(!nav)return;function save(){send(mine(),null).catch(function(){location.reload()})}
nav.addEventListener('dragstart',function(e){var r=e.target.closest&&e.target.closest('[data-own]');if(!r)return;drag=r;r.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',r.getAttribute('data-fav'))});
nav.addEventListener('dragover',function(e){if(!drag)return;e.preventDefault();var r=e.target.closest('.side-row');if(!r||r===drag)return;var box=r.getBoundingClientRect();nav.insertBefore(drag,e.clientY>box.top+box.height/2?r.nextSibling:r)});
nav.addEventListener('drop',function(e){if(drag)e.preventDefault()});
nav.addEventListener('dragend',function(){if(!drag)return;drag.classList.remove('dragging');drag=null;save()});
nav.addEventListener('keydown',function(e){if(!e.altKey||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;var r=e.target.closest('[data-own]');if(!r)return;var t=e.key==='ArrowUp'?r.previousElementSibling:r.nextElementSibling;e.preventDefault();if(!t)return;nav.insertBefore(r,e.key==='ArrowUp'?t:t.nextSibling);e.target.focus();save()})})();`;


/** A page body draws its own breadcrumb, as the Inbox's pane shows it; on a whole page the frame lifts the first one into the bar. */
const LEADING_CRUMBS = /(<nav class="crumbs" aria-label="Breadcrumb">[\s\S]*?<\/nav>)/;

function crumbsHtml(o: FrameOptions): string {
  const lifted = o.crumbs ? undefined : LEADING_CRUMBS.exec(o.body)?.[1];
  if (lifted) return lifted;
  const list = o.crumbs?.length ? o.crumbs : [{ label: o.title }];
  return `<nav class="crumbs" aria-label="Breadcrumb">${list.map((c, i) => (i === list.length - 1 ? `<span aria-current="page">${escapeHtml(c.label)}</span>` : c.href ? `<a href="${escapeHtml(c.href)}">${escapeHtml(c.label)}</a><span class="sep" aria-hidden="true">›</span>` : `<span>${escapeHtml(c.label)}</span><span class="sep" aria-hidden="true">›</span>`)).join('')}</nav>`;
}

/** The phone's tab bar: the Inbox, My work, the spaces drawer, and search on its own round button. */
function tabBar(o: FrameOptions): string {
  const k = o.place.kind;
  return `<div class="tabbar"><nav aria-label="Places"><a href="/"${cur(k === 'home')}>${ico('inbox', 18)}<span>Inbox</span></a><a href="/work"${cur(k === 'work')}>${ico('check', 18)}<span>My work</span></a><button type="button" data-nav="open" aria-controls="side"${k === 'workspace' ? ' class="on"' : ''}>${ico('grid', 18)}<span>Spaces</span></button><a href="/?show=mentions"${cur(k === 'mentions')}>${ico('at', 18)}<span>Mentions</span></a></nav><button class="tab-find" type="button" data-cmdk aria-label="Search">${ico('search', 20)}</button></div>`;
}

export function appPage(o: FrameOptions, script = ''): string {
  const bar = `<header class="bar"><button class="btn ghost icon menu-btn" type="button" data-nav="open" aria-controls="side" aria-expanded="false" aria-label="Open the menu">${ico('menu', 18)}</button>${crumbsHtml(o)}<div class="tools"><button class="btn ghost sm icon bar-jump" type="button" data-cmdk aria-label="Search">${ico('search', 15)}</button>${o.importHref ? `<a class="btn sm" href="${escapeHtml(o.importHref)}">${ico('import', 15)}<span class="label">Import</span></a>` : ''}${o.newHref ? `<a class="btn primary sm" href="${escapeHtml(o.newHref)}">${ico('plus', 15)}<span class="label">New diagram</span></a>` : ''}</div></header>`;
  const jump = `<dialog class="cmdk" id="cmdk" aria-label="Search"><form role="search" method="get" action="/"><label class="cmdk-in">${ico('search')}<span class="sr-only">Search everything</span><input name="q" type="search" placeholder="Search names, facts, questions, records" value="${escapeHtml(o.query ?? '')}" autocomplete="off"></label><p class="cmdk-foot"><span>Press <kbd>Enter</kbd> to search</span><span><kbd>Esc</kbd> to close</span></p></form></dialog>`;
  const theme = o.user.theme === 'light' || o.user.theme === 'dark' ? o.user.theme : undefined;
  return page(o.title, `<div class="app">${sidebar(o)}<div class="scrim" data-nav="close" aria-hidden="true"></div><div class="app-main">${o.csrf ? `<meta name="csrf" content="${escapeHtml(o.csrf)}">` : ''}${o.user.viewing ? viewingBanner(o.user.viewing) : ''}${bar}<main class="wrap" id="main">${o.crumbs ? o.body : o.body.replace(LEADING_CRUMBS, '')}</main></div></div>${tabBar(o)}${jump}`, o.nonce, FRAME_SCRIPT + (o.user.favorites ? FAVORITES_SCRIPT : '') + script, theme);
}
