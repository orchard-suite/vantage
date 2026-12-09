/**
 * The narrow rail (VAN-5017): Desk, Map, Floor, Sprout (its full-screen
 * view, VAN-5042 point 4), Spaces (folds the panel), Library, and Search, with Settings and the reader's face at its foot; and
 * on a phone, the bottom bar in its place: Desk, Floor, Create, Spaces,
 * Search. Each place's address is one constant.
 */
import { useRef, useState } from 'react';
import type { FramePlace } from '../../../hub/src/web/app-page.ts';
import { READER_THEMES, type ReaderTheme } from '../../../hub/src/theme.ts';
import { markSvg } from '../../../render/src/kit.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { PersonFace } from '../kit/marks.tsx';
import { useDismiss } from '../kit/controls.tsx';
import { named } from '../lib/people.ts';
import { send } from '../lib/api.ts';
import type { FrameModel } from '../lib/frame.ts';
import { SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import { SproutFace } from './sprout-face.tsx';

/** Where each rail place opens. */
export const RAIL = { desk: '/', map: '/map', floor: '/floor', sprout: SPROUT_PAGE, library: '/library', search: '/search', settings: '/settings' } as const;

export type RailPlace = 'desk' | 'map' | 'floor' | 'sprout' | 'library' | 'search' | 'settings';

/** Whether an address is Sprout's full-screen view or one of its conversations. */
export const atSprout = (path: string): boolean => path === SPROUT_PAGE || path.startsWith(`${SPROUT_PAGE}/`) || path.startsWith(`${SPROUT_PAGE}?`);

/** The rail place a page is, if it is one; every other page lights its row in the Spaces panel instead. */
export function railOf(place: FramePlace, searching: boolean, path = ''): RailPlace | undefined {
  if (searching) return 'search';
  if (atSprout(path)) return 'sprout';
  switch (place.kind) {
    case 'home':
    case 'work':
    case 'mentions':
      return 'desk';
    case 'map':
      return 'map';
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

/** A badge's words: the count, and past 99 just 99+. */
const badgeText = (n: number): string => (n > 99 ? '99+' : String(n));

const MARK = markSvg(24, 'hm');

function RailLink({ place, icon, label, on, badge = 0, says = '' }: { readonly place: RailPlace; readonly icon: IconName; readonly label: string; readonly on: RailPlace | undefined; readonly badge?: number; readonly says?: string }) {
  return (
    <a className="rb" href={RAIL[place]} data-rail={place} {...(on === place ? { 'aria-current': 'page' as const } : {})} title={label}>
      <span className="ri">
        <Icon name={icon} size={18} />
        {badge > 0 ? (
          <span className="rb-badge" aria-label={`${badge} ${says}`}>
            {badgeText(badge)}
          </span>
        ) : null}
      </span>
      <span className="lbl">{label}</span>
    </a>
  );
}

const THEME_LABEL: Record<ReaderTheme, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };
const THEME_ICON: Record<ReaderTheme, IconName> = { system: 'monitor', light: 'sun', dark: 'moon' };

/** Wears a look on the page at once: light or dark as picked, else the system's. */
export function wearTheme(t: ReaderTheme): void {
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  else document.documentElement.removeAttribute('data-theme');
}

/** Auto, Light, Dark: the look the reader picked, for every hub page and every diagram they open. */
export function ThemePick({ theme, onChange }: { readonly theme: ReaderTheme; readonly onChange: (t: ReaderTheme) => void }) {
  const pick = (t: ReaderTheme): void => {
    const was = theme;
    wearTheme(t);
    onChange(t);
    send('PUT', '/api/v1/me/theme', { theme: t }).catch(() => {
      wearTheme(was);
      onChange(was);
    });
  };
  return (
    <div className="seg theme-pick" role="group" aria-label="Look">
      {READER_THEMES.map((t) => (
        <button key={t} type="button" aria-pressed={t === theme} title={t === 'system' ? 'Follow your system setting' : `Always ${t}`} onClick={() => pick(t)}>
          <Icon name={THEME_ICON[t]} size={14} />
          {THEME_LABEL[t]}
        </button>
      ))}
    </div>
  );
}

/** The reader's face at the rail's foot and what opens from it: their account, the look, the API, view as, sign out, and the release. */
function MeMenu({ frame }: { readonly frame: FrameModel }) {
  const u = frame.user;
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ReaderTheme>(u.theme);
  const at = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), at);
  const go = (): void => setOpen(false);
  return (
    <div className="me-menu" ref={at}>
      <button type="button" className="rb" aria-expanded={open} aria-label={`${u.name}: your account, look, and sign out`} title={named(u.name)} onClick={() => setOpen(!open)}>
        <span className="ri">
          <PersonFace who={u.name} size="lg" />
        </span>
      </button>
      {open ? (
        <div className="menu me-pop open" role="menu" aria-label="You">
          <div className="me-who">
            <b>{named(u.name)}</b>
            {u.email && u.email !== u.name ? <span>{u.email}</span> : null}
          </div>
          <a role="menuitem" href="/time" onClick={go}>
            <Icon name="clock" size={15} />
            Timesheet
          </a>
          <a role="menuitem" href={RAIL.settings} onClick={go}>
            <Icon name="gear" size={15} />
            Settings
          </a>
          <a role="menuitem" href="/settings/tokens" onClick={go}>
            <Icon name="key" size={15} />
            Tokens and connections
          </a>
          <a role="menuitem" href="/api" onClick={go}>
            <Icon name="book" size={15} />
            API
          </a>
          {u.admin ? (
            <>
              <a role="menuitem" href="/admin" onClick={go}>
                <Icon name="layers" size={15} />
                Admin
              </a>
              <a role="menuitem" href="/admin/access" title="See the hub as someone else sees it, read-only" onClick={go}>
                <Icon name="users" size={15} />
                View as someone
              </a>
            </>
          ) : null}
          <div role="separator" />
          <div className="me-look" role="group" aria-label="Look">
            <span className="caps">Look</span>
            <ThemePick theme={theme} onChange={setTheme} />
          </div>
          {u.signOut ? (
            <>
              <div role="separator" />
              <a role="menuitem" href="/auth/logout">
                <Icon name="out" size={15} />
                Sign out
              </a>
            </>
          ) : null}
          <p className="release" title="The release this hub runs">
            Vantage {frame.version}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** The rail beside the Spaces panel. */
export function Rail({ frame, on, panelOpen, onPanel, onPalette }: { readonly frame: FrameModel; readonly on: RailPlace | undefined; readonly panelOpen: boolean; readonly onPanel: () => void; readonly onPalette: () => void }) {
  const prefs = frame.shell.prefs;
  const badges = frame.shell.badges;
  // Desk, Floor, and Library show unless the reader hid them, or (Desk and Floor) asked for them only while their badge counts something; the place they are on always shows.
  const shown = (place: 'desk' | 'floor' | 'library'): boolean => {
    const pick = prefs[`rail.${place}`] ?? 'show';
    return on === place || pick === 'show' || (pick === 'badged' && place !== 'library' && badges[place] > 0);
  };
  return (
    <nav className="rail" aria-label="Main">
      <a className="logo" href={RAIL.desk} aria-label="Vantage, your Desk" dangerouslySetInnerHTML={{ __html: MARK }} />
      {shown('desk') ? <RailLink place="desk" icon="desk" label="Desk" on={on} badge={badges.desk} says="wait on you" /> : null}
      <RailLink place="map" icon="road" label="Map" on={on} />
      {shown('floor') ? <RailLink place="floor" icon="floor" label="Floor" on={on} badge={badges.floor} says="of your agents at work" /> : null}
      <a className="rb" href={RAIL.sprout} data-rail="sprout" {...(on === 'sprout' ? { 'aria-current': 'page' as const } : {})} title="Sprout: today's conversation and your others">
        <span className="ri">
          <SproutFace state="resting" size={19} />
        </span>
        <span className="lbl">Sprout</span>
      </a>
      <button type="button" className="rb" aria-controls="spaces" aria-pressed={panelOpen} title="Spaces  [ " onClick={onPanel}>
        <span className="ri">
          <Icon name="spaces" size={18} />
        </span>
        <span className="lbl">Spaces</span>
      </button>
      {shown('library') ? <RailLink place="library" icon="book" label="Library" on={on} /> : null}
      <button type="button" className="rb" data-rail="search" {...(on === 'search' ? { 'aria-current': 'page' as const } : {})} title="Search  Cmd K" onClick={onPalette}>
        <span className="ri">
          <Icon name="search" size={18} />
        </span>
        <span className="lbl">Search</span>
      </button>
      <div className="foot">
        <a className="rb" href={RAIL.settings} data-rail="settings" {...(on === 'settings' ? { 'aria-current': 'page' as const } : {})} title="Settings" aria-label="Settings">
          <span className="ri">
            <Icon name="gear" size={18} />
          </span>
        </a>
        <MeMenu frame={frame} />
      </div>
    </nav>
  );
}

/** The phone's bottom bar: Desk, Floor, a round Create, Spaces (the panel as a sheet), and Search. */
export function TabBar({ on, inSpace, badges, onPanel, onCreate }: { readonly on: RailPlace | undefined; readonly inSpace: boolean; readonly badges: { readonly desk: number; readonly floor: number }; readonly onPanel: () => void; readonly onCreate: () => void }) {
  const b = (n: number) =>
    n > 0 ? (
      <span className="rb-badge" aria-hidden="true">
        {badgeText(n)}
      </span>
    ) : null;
  const cur = (p: RailPlace) => (on === p ? { 'aria-current': 'page' as const } : {});
  return (
    <nav className="tabbar" aria-label="Main">
      <a href={RAIL.desk} {...cur('desk')}>
        <Icon name="desk" size={20} />
        {b(badges.desk)}
        <span>Desk</span>
      </a>
      <a href={RAIL.map} {...cur('map')}>
        <Icon name="road" size={20} />
        <span>Map</span>
      </a>
      <a href={RAIL.floor} {...cur('floor')}>
        <Icon name="floor" size={20} />
        {b(badges.floor)}
        <span>Floor</span>
      </a>
      <button type="button" className="tb-create" aria-label="Create" onClick={onCreate}>
        <Icon name="plus" size={22} />
      </button>
      <button type="button" aria-controls="spaces" {...(inSpace ? { 'aria-current': 'page' as const } : {})} onClick={onPanel}>
        <Icon name="spaces" size={20} />
        <span>Spaces</span>
      </button>
      <a href={RAIL.search} {...cur('search')}>
        <Icon name="search" size={20} />
        <span>Search</span>
      </a>
    </nav>
  );
}
