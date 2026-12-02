/**
 * The narrow rail (VAN-5017): Desk, Floor, Spaces (folds the panel),
 * Library, and Search, with Settings and the reader's face at its foot; and
 * on a phone, the bottom bar in its place: Desk, Floor, Create, Spaces,
 * Search. Each place's address is one constant, so a part that builds a
 * place repoints it here in one line.
 */
import { escapeHtml } from './html.ts';
import { ico, type IconName } from './icons.ts';
import { personFace } from './grammar.ts';
import { named } from './marks.ts';
import { HUB_VERSION } from '../version.ts';
import { MARK } from './look.ts';
import { READER_THEMES, type ReaderTheme } from '../theme.ts';
import type { FrameOptions, FramePlace } from './frame.ts';

/** Where each rail place opens. */
export const RAIL = {
  desk: '/',
  floor: '/floor',
  library: '/library',
  search: '/search',
  settings: '/settings',
} as const;

export type RailPlace = 'desk' | 'floor' | 'library' | 'search' | 'settings';

/** The rail place a page is, if it is one; every other page lights its row in the Spaces panel instead. */
export function railOf(place: FramePlace, searching: boolean): RailPlace | undefined {
  if (searching) return 'search';
  switch (place.kind) {
    case 'home':
    case 'work':
    case 'mentions':
      return 'desk';
    case 'runs':
      return 'floor';
    case 'library':
    case 'shared':
    case 'starred':
      return 'library';
    case 'account':
    case 'admin':
      return 'settings';
    default:
      return undefined;
  }
}

const cur = (on: boolean): string => (on ? ' aria-current="page"' : '');

/** A badge's words: the count, and past 99 just 99+. */
const badgeText = (n: number): string => (n > 99 ? '99+' : String(n));

function railLink(place: RailPlace, href: string, icon: IconName, label: string, on: RailPlace | undefined, badge = 0, says = ''): string {
  const b = badge > 0 ? `<span class="rb-badge" aria-label="${badge} ${says}">${badgeText(badge)}</span>` : '';
  return `<a class="rb" href="${href}" data-rail="${place}"${cur(on === place)} title="${label}"><span class="ri">${ico(icon, 18)}${b}</span><span class="lbl">${label}</span></a>`;
}

const THEME_LABEL: Record<ReaderTheme, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };
const THEME_ICON = { system: 'monitor', light: 'sun', dark: 'moon' } as const;

/** Auto, Light, Dark: the look the reader picked, for every hub page and every diagram they open. */
function themePick(theme: ReaderTheme): string {
  const buttons = READER_THEMES.map((t) => `<button type="button" data-theme-pick="${t}" aria-pressed="${t === theme}" title="${t === 'system' ? 'Follow your system setting' : `Always ${t}`}">${ico(THEME_ICON[t], 14)}${THEME_LABEL[t]}</button>`).join('');
  return `<div class="seg theme-pick" role="group" aria-label="Look">${buttons}</div>`;
}

/** The reader's face at the rail's foot and what opens from it: their account, the look, the API, view as, sign out, and the release. */
function meMenu(o: FrameOptions): string {
  const u = o.user;
  const out = u.signOut ? `<div role="separator"></div><a role="menuitem" href="/auth/logout">${ico('out', 15)}Sign out</a>` : '';
  return `<details class="me-menu"><summary class="rb" aria-label="${escapeHtml(u.name)}: your account, look, and sign out" title="${escapeHtml(named(u.name))}"><span class="ri">${personFace(u.name, 'lg')}</span></summary>
<div class="menu me-pop" role="menu" aria-label="You"><div class="me-who"><b>${escapeHtml(named(u.name))}</b>${u.email && u.email !== u.name ? `<span>${escapeHtml(u.email)}</span>` : ''}</div><a role="menuitem" href="/time">${ico('clock', 15)}Timesheet</a><a role="menuitem" href="${RAIL.settings}">${ico('gear', 15)}Settings</a><a role="menuitem" href="/settings/tokens">${ico('key', 15)}Tokens and connections</a><a role="menuitem" href="/api">${ico('book', 15)}API</a>${u.admin ? `<a role="menuitem" href="/admin">${ico('layers', 15)}Admin</a><a role="menuitem" href="/admin/access" title="See the hub as someone else sees it, read-only">${ico('users', 15)}View as someone</a>` : ''}<div role="separator"></div><div class="me-look" role="group" aria-label="Look"><span class="caps">Look</span>${themePick(u.theme ?? 'system')}</div>${out}<p class="release" title="The release this hub runs">Vantage ${escapeHtml(HUB_VERSION)}</p></div></details>`;
}

/** The rail beside the Spaces panel. */
export function rail(o: FrameOptions, on: RailPlace | undefined, panelOpen: boolean): string {
  // Desk, Floor, and Library show unless the reader hid them, or (Desk and Floor) asked for them only while their badge counts something; the place they are on always shows.
  const prefs = o.user.shell?.prefs;
  const badges = o.user.shell?.badges ?? { desk: 0, floor: 0 };
  const shown = (place: 'desk' | 'floor' | 'library'): boolean => {
    const pick = prefs?.[`rail.${place}`] ?? 'show';
    return on === place || pick === 'show' || (pick === 'badged' && place !== 'library' && badges[place] > 0);
  };
  return `<nav class="rail" aria-label="Main"><a class="logo" href="${RAIL.desk}" aria-label="Vantage, your Desk">${MARK}</a>
${shown('desk') ? railLink('desk', RAIL.desk, 'desk', 'Desk', on, badges.desk, 'wait on you') : ''}${shown('floor') ? railLink('floor', RAIL.floor, 'floor', 'Floor', on, badges.floor, 'of your agents at work') : ''}<button type="button" class="rb" data-panel-toggle aria-controls="spaces" aria-pressed="${panelOpen}" title="Spaces  [ "><span class="ri">${ico('spaces', 18)}</span><span class="lbl">Spaces</span></button>${shown('library') ? railLink('library', RAIL.library, 'book', 'Library', on) : ''}<button type="button" class="rb" data-palette data-rail="search"${cur(on === 'search')} title="Search  Cmd K"><span class="ri">${ico('search', 18)}</span><span class="lbl">Search</span></button>
<div class="foot"><a class="rb" href="${RAIL.settings}" data-rail="settings"${cur(on === 'settings')} title="Settings" aria-label="Settings"><span class="ri">${ico('gear', 18)}</span></a>${meMenu(o)}</div></nav>`;
}

/** The phone's bottom bar: Desk, Floor, a round Create, Spaces (the panel as a sheet), and Search, the full page, where a phone has the room the palette lacks. */
export function tabBar(on: RailPlace | undefined, inSpace: boolean, badges: { readonly desk: number; readonly floor: number } = { desk: 0, floor: 0 }): string {
  const b = (n: number): string => (n > 0 ? `<span class="rb-badge" aria-hidden="true">${badgeText(n)}</span>` : '');
  return `<nav class="tabbar" aria-label="Main"><a href="${RAIL.desk}"${cur(on === 'desk')}>${ico('desk', 20)}${b(badges.desk)}<span>Desk</span></a><a href="${RAIL.floor}"${cur(on === 'floor')}>${ico('floor', 20)}${b(badges.floor)}<span>Floor</span></a><button type="button" class="tb-create" data-create aria-label="Create">${ico('plus', 22)}</button><button type="button" data-panel-toggle aria-controls="spaces"${inSpace ? ' aria-current="page"' : ''}>${ico('spaces', 20)}<span>Spaces</span></button><a href="${RAIL.search}"${cur(on === 'search')}>${ico('search', 20)}<span>Search</span></a></nav>`;
}
