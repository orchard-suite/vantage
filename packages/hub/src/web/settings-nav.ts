/**
 * Settings has one nav (VAN-5017): the reader's account (Preferences,
 * Notifications, Tokens and connections, Your jobs), the spaces they own (each one's
 * settings), then Admin for org admins (Overview, People, Workspaces,
 * Access, Governance, Model use, Agent spend, Jobs, Connectors and
 * publications, Hub settings). Every settings and admin page draws its
 * body beside it through `settingsPage`, so the nav is the same on each.
 * On a phone the nav gives way to the page; /settings lists it instead.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeDocument } from './home-data.ts';
import { appPage, type Crumb, type PageAction } from './frame.ts';
import { frameWorkspaces, type HomeUser } from './home.ts';
import { escapeHtml } from './html.ts';
import { ico, type IconName } from './icons.ts';
import { spaceTile } from './shell-panel.ts';

/** What every settings and admin page needs to draw its frame and the nav. */
export interface SettingsFrame {
  readonly nonce: string;
  readonly csrf?: string;
  readonly user: HomeUser & { readonly admin?: boolean };
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly documents: readonly HomeDocument[];
  readonly agents: AgentSetup;
  readonly now?: number;
}

export type AccountPage = 'menu' | 'preferences' | 'notifications' | 'tokens' | 'jobs';
export type AdminPage = 'overview' | 'people' | 'workspaces' | 'access' | 'governance' | 'revisions' | 'spend' | 'jobs' | 'load' | 'flows' | 'hub';
/** Where a settings page sits in the nav: an account page, a space's settings by slug, or an admin section. */
export type SettingsOn = { readonly account: AccountPage } | { readonly space: string } | { readonly admin: AdminPage };

export const ACCOUNT_LINKS: readonly (readonly [Exclude<AccountPage, 'menu'>, string, IconName, string])[] = [
  ['preferences', 'Preferences', 'sun', '/settings/preferences'],
  ['notifications', 'Notifications', 'bell', '/settings/notifications'],
  ['tokens', 'Tokens and connections', 'link', '/settings/tokens'],
  ['jobs', 'Your jobs', 'play', '/settings/jobs'],
];

export const ADMIN_LINKS: readonly (readonly [AdminPage, string, IconName, string])[] = [
  ['overview', 'Overview', 'layers', '/admin'],
  ['people', 'People', 'users', '/admin/people'],
  ['workspaces', 'Workspaces', 'spaces', '/admin/workspaces'],
  ['access', 'Access', 'shield', '/admin/access'],
  ['governance', 'Governance', 'org', '/admin/governance'],
  ['revisions', 'Model use', 'chart', '/admin/revisions'],
  ['spend', 'Agent spend', 'coin', '/admin/spend'],
  ['jobs', 'Jobs', 'play', '/admin/jobs'],
  ['load', 'Load', 'monitor', '/admin/load'],
  ['flows', 'Connectors and publications', 'updown', '/admin/flows'],
  ['hub', 'Hub settings', 'sliders', '/admin/settings'],
];

export const spaceSettingsHref = (slug: string): string => `/settings/spaces/${encodeURIComponent(slug)}`;

/** The team spaces the reader owns, by name: the ones whose settings are theirs to change. */
export function ownedSpaces(f: Pick<SettingsFrame, 'workspaces' | 'user'>): AccessibleWorkspace[] {
  return f.workspaces.filter((w) => w.kind === 'team' && w.owner_user_id === f.user.id).sort((a, b) => a.name.localeCompare(b.name));
}

/** How many owned spaces the nav names before it says how many more. */
const NAV_SPACES = 6;

const cur = (on: boolean): string => (on ? ' aria-current="page"' : '');

function link(href: string, icon: string, label: string, on: boolean): string {
  return `<a class="st-nv" href="${escapeHtml(href)}"${cur(on)}>${icon}<span class="t">${escapeHtml(label)}</span></a>`;
}

/** The current page's own sections, as links to their anchors under its nav line. */
function sectionLinks(sections: readonly (readonly [string, string])[]): string {
  return sections.length ? `<div class="st-tree">${sections.map(([label, id]) => `<a class="st-nv sub" href="#${escapeHtml(id)}"><span class="t">${escapeHtml(label)}</span></a>`).join('')}</div>` : '';
}

/** The nav: Back to the Desk, Your account, Spaces you own (with the open one even when another person owns it), and Admin for an admin. */
export function settingsNav(f: SettingsFrame, on: SettingsOn, sections: readonly (readonly [string, string])[] = [], openSpace?: Pick<AccessibleWorkspace, 'slug' | 'name'>): string {
  const here = (x: SettingsOn): boolean => JSON.stringify(x) === JSON.stringify(on);
  let h = `<a class="st-back" href="/">${ico('left', 14)}Back to the Desk</a><div class="st-sg">Your account</div>`;
  for (const [page, label, icon, href] of ACCOUNT_LINKS) h += link(href, ico(icon, 14), label, here({ account: page })) + (here({ account: page }) ? sectionLinks(sections) : '');
  const owned = ownedSpaces(f);
  const open = 'space' in on ? on.space : undefined;
  const shown = owned.slice(0, NAV_SPACES);
  if (open && !shown.some((w) => w.slug === open)) {
    const w = owned.find((x) => x.slug === open) ?? openSpace;
    if (w) shown.push(w as AccessibleWorkspace);
  }
  if (shown.length) {
    h += '<div class="st-sg">Spaces you own</div>';
    for (const w of shown) h += link(spaceSettingsHref(w.slug), spaceTile(w), w.name, open === w.slug) + (open === w.slug ? sectionLinks(sections) : '');
    const more = owned.length - owned.slice(0, NAV_SPACES).length;
    if (more > 0) h += link('/settings#spaces', ico('more', 14), `${more} more ${more === 1 ? 'space' : 'spaces'}`, false);
  }
  if (f.user.admin) {
    h += '<div class="st-sg">Admin</div>';
    for (const [page, label, icon, href] of ADMIN_LINKS) h += link(href, ico(icon, 14), label, here({ admin: page }));
  }
  return `<nav class="st-nav" aria-label="Settings">${h}</nav>`;
}

export interface SettingsPageOptions {
  readonly title: string;
  readonly on: SettingsOn;
  readonly body: string;
  /** The steps after Settings; by default the title alone. */
  readonly crumbs?: readonly Crumb[];
  readonly actions?: readonly PageAction[];
  /** The page's own sections, linked under its nav line. */
  readonly sections?: readonly (readonly [string, string])[];
  /** A wide body, for tables and charts. */
  readonly wide?: boolean;
  /** The space whose settings these are, when the reader does not own it. */
  readonly space?: Pick<AccessibleWorkspace, 'slug' | 'name'>;
  readonly script?: string;
}

/** A settings or admin page: the frame, the one nav, the body beside it, and the toast a page's script fills. */
export function settingsPage(f: SettingsFrame, o: SettingsPageOptions): string {
  const { spaces, shared, starred } = frameWorkspaces(f.workspaces, f.documents, f.user.id);
  const crumbs: Crumb[] = [{ label: 'Settings', href: '/settings' }, ...(o.crumbs ?? [{ label: o.title }])];
  const menu = 'account' in o.on && o.on.account === 'menu';
  const toast = '<div class="toast toast-float" id="toast" role="status" hidden><span></span></div>';
  const body = `<div class="sett${menu ? ' st-menu-page' : ''}">${settingsNav(f, o.on, o.sections ?? [], o.space)}<div class="st-body${o.wide ? ' wide' : ''}">${o.body}</div></div>${toast}`;
  return appPage(
    {
      title: o.title,
      nonce: f.nonce,
      ...(f.csrf ? { csrf: f.csrf } : {}),
      user: f.user,
      workspaces: spaces,
      sharedCount: shared,
      starredCount: starred,
      place: { kind: 'admin' in o.on ? 'admin' : 'account' },
      agents: f.agents,
      crumbs: menu ? [{ label: 'Settings' }] : crumbs,
      ...(o.actions ? { actions: o.actions } : {}),
      body,
    },
    SETTINGS_SCRIPT + (o.script ?? ''),
  );
}

/**
 * Every settings control saves itself: a `vt-pick` from a segmented control
 * or a menu button with `data-pref` puts that preference, a `.switch` with
 * `data-pref` puts true or false, and `[data-pref-reset]` puts one back on
 * its default. They write the reader's own, or the organization's defaults
 * where the page says so (`data-pref-api`). The toast says it saved, and a change that redraws the
 * frame (the look, the rail) reloads. A `[data-revoke]` button (a token,
 * an app, an agent, a deputy) asks once more, then deletes it through the
 * API (`data-what` names the collection) and takes its row away.
 */
export const SETTINGS_SCRIPT = `(function(){var t=document.getElementById('toast');
window.vtSay=function(s){if(!t)return;t.querySelector('span').textContent=s;t.hidden=false;clearTimeout(t._h);t._h=setTimeout(function(){t.hidden=true},2600)};
function value(el,v){var k=el.getAttribute('data-kind');return k==='bool'?v==='true':v}
function api(){var a=document.querySelector('[data-pref-api]');return a?a.getAttribute('data-pref-api'):'/api/v1/me/prefs'}
function put(name,v,reload){var b={};b[name]=v;return vtSend('PUT',api(),b).then(function(){vtSay('Saved.');if(reload)location.reload()}).catch(function(e){vtSay(e.message||'That did not save. Try again.')})}
document.addEventListener('vt-pick',function(e){var el=e.target.closest('[data-pref]');if(!el)return;var name=el.getAttribute('data-pref');put(name,value(el,e.detail.value),el.hasAttribute('data-reload'));document.dispatchEvent(new CustomEvent('vt-pref',{detail:{name:name,value:e.detail.value}}))});
document.addEventListener('click',function(e){var s=e.target.closest('.switch[data-pref]');if(s){var on=s.getAttribute('aria-checked')!=='true';s.setAttribute('aria-checked',String(on));put(s.getAttribute('data-pref'),on,s.hasAttribute('data-reload'));return}
var r=e.target.closest('[data-pref-reset]');if(r){vtSend('DELETE',api()+'/'+encodeURIComponent(r.getAttribute('data-pref-reset'))).then(function(){location.reload()}).catch(function(x){vtSay(x.message||'That did not work.')});return}
var v=e.target.closest('[data-revoke]');if(!v||v.disabled)return;if(!v.hasAttribute('data-sure')){v.setAttribute('data-sure','');v.classList.add('danger');v.textContent=v.textContent+' it';return}v.disabled=true;
vtSend('DELETE','/api/v1/'+(v.getAttribute('data-what')||'tokens')+'/'+encodeURIComponent(v.getAttribute('data-revoke'))).then(function(){var row=v.closest('.st-tr,.st-card,li');if(row)row.remove();vtSay('Done.')}).catch(function(x){v.disabled=false;vtSay(x.message||'That did not work.')})})})();`;
