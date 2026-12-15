/**
 * The narrow rail (VAN-5044 point 6, VAN-5054): Today, Inbox, My work,
 * Goals, Orchestrate, Agents, Library, and Sprout (the dock, VAN-5042), with
 * Settings and the reader's face at its foot; and on a phone, the bottom
 * bar in its place: Today, Inbox, My work, Goals, Orchestrate, Sprout, and
 * More, which holds Agents, Library, Settings, the Spaces sheet, and New.
 * Each place's address is one constant.
 */
import { useRef, useState, type ReactNode } from 'react';
import type { FramePlace } from '../../../hub/src/web/app-page.ts';
import type { RailBadges } from '../../../hub/src/web/rail-badges.ts';
import { READER_THEMES, type ReaderTheme } from '../../../hub/src/theme.ts';
import { markSvg } from '../../../render/src/kit.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { PersonFace } from '../kit/marks.tsx';
import { useDismiss } from '../kit/controls.tsx';
import { named } from '../lib/people.ts';
import { send } from '../lib/api.ts';
import type { FrameModel } from '../lib/frame.ts';
import { SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import { orgHref } from '../../../hub/src/web/organization-paths.ts';

/** Where each rail place opens. */
export const RAIL = { today: '/', inbox: '/inbox', mine: '/mine', goals: '/goals', orchestrate: '/orchestrate', agents: '/floor', library: '/library', sprout: SPROUT_PAGE, hub: '/hub', search: '/search', settings: '/settings' } as const;

export type RailPlace = keyof typeof RAIL;

/** The places the phone's More holds; More is lit on each. */
const IN_MORE: readonly RailPlace[] = ['agents', 'library', 'hub', 'settings'];

/** Whether an address is Sprout's full-screen view or one of its conversations. */
export const atSprout = (path: string): boolean => path === SPROUT_PAGE || path.startsWith(`${SPROUT_PAGE}/`) || path.startsWith(`${SPROUT_PAGE}?`);

/** The rail place a page is, if it is one; every other page lights its row in the Spaces panel instead. */
export function railOf(place: FramePlace, searching: boolean, path = ''): RailPlace | undefined {
  if (searching) return 'search';
  if (atSprout(path)) return 'sprout';
  switch (place.kind) {
    case 'home':
      return 'today';
    case 'inbox':
    case 'mentions':
      return 'inbox';
    case 'work':
      return 'mine';
    case 'goals':
      return 'goals';
    case 'map':
      return 'orchestrate';
    case 'runs':
      return 'agents';
    case 'library':
    case 'shared':
    case 'starred':
      return 'library';
    case 'hub':
    case 'admin':
      return 'hub';
    case 'account':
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
          <PersonFace who={u.who} size="lg" />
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
          {u.hub ? (
            <a role="menuitem" href={RAIL.hub} onClick={go}>
              <Icon name="overview" size={15} />
              Control room
            </a>
          ) : null}
          {u.admin ? (
            <a role="menuitem" href={orgHref({ tab: 'access' })} title="See the hub as someone else sees it, read-only" onClick={go}>
              <Icon name="users" size={15} />
              View as someone
            </a>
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

/** The rail beside the Spaces panel. `sprout` is Sprout's button, which opens the dock. */
export function Rail({ frame, on, sprout }: { readonly frame: FrameModel; readonly on: RailPlace | undefined; readonly sprout: ReactNode }) {
  const prefs = frame.shell.prefs;
  const badges = frame.shell.badges;
  // Inbox, Agents, and Library show unless the reader hid them, or (Inbox and Agents) asked for them only while their badge counts something; the place they are on always shows.
  const shown = (place: 'inbox' | 'agents' | 'library'): boolean => {
    const pick = prefs[`rail.${place}`] ?? 'show';
    return on === place || pick === 'show' || (pick === 'badged' && place !== 'library' && badges[place] > 0);
  };
  return (
    <nav className="rail" aria-label="Main">
      <a className="logo" href={RAIL.today} aria-label="Vantage, Today" dangerouslySetInnerHTML={{ __html: MARK }} />
      <RailLink place="today" icon="home" label="Today" on={on} />
      {shown('inbox') ? <RailLink place="inbox" icon="inbox" label="Inbox" on={on} badge={badges.inbox} says="wait on you" /> : null}
      <RailLink place="mine" icon="clock" label="My work" on={on} />
      <RailLink place="goals" icon="target" label="Goals" on={on} />
      <RailLink place="orchestrate" icon="road" label="Orchestrate" on={on} />
      {shown('agents') ? <RailLink place="agents" icon="floor" label="Agents" on={on} badge={badges.agents} says="of your agents at work" /> : null}
      {shown('library') ? <RailLink place="library" icon="book" label="Library" on={on} /> : null}
      {sprout}
      {frame.user.hub ? <RailLink place="hub" icon="overview" label="Hub" on={on} /> : null}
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

const tabBadge = (n: number) =>
  n > 0 ? (
    <span className="rb-badge" aria-hidden="true">
      {badgeText(n)}
    </span>
  ) : null;

/** More on the phone's bar: Agents, Library, Hub for those who open it, and Settings, then the Spaces sheet and New. */
function More({ on, agents, hub, creates, onPanel, onCreate }: { readonly on: RailPlace | undefined; readonly agents: number; readonly hub: boolean; readonly creates: boolean; readonly onPanel: () => void; readonly onCreate: () => void }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), at);
  const lit = on !== undefined && IN_MORE.includes(on);
  const go = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const link = (place: RailPlace, icon: IconName, label: string, badge = 0) => (
    <a role="menuitem" href={RAIL[place]} {...(on === place ? { 'aria-current': 'page' as const } : {})} onClick={() => setOpen(false)}>
      <Icon name={icon} size={18} />
      {label}
      {badge ? <span className="rb-badge">{badgeText(badge)}</span> : null}
    </a>
  );
  return (
    <div className="tb-more" ref={at}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} {...(lit ? { 'aria-current': 'page' as const } : {})} onClick={() => setOpen(!open)}>
        <Icon name="more" size={20} />
        {tabBadge(agents)}
        <span>More</span>
      </button>
      {open ? (
        <div className="menu tb-sheet open" role="menu" aria-label="More">
          {link('agents', 'floor', 'Agents', agents)}
          {link('library', 'book', 'Library')}
          {hub ? link('hub', 'overview', 'Hub') : null}
          {link('settings', 'gear', 'Settings')}
          <div role="separator" />
          <button type="button" role="menuitem" aria-controls="spaces" onClick={go(onPanel)}>
            <Icon name="spaces" size={18} />
            Spaces
          </button>
          {creates ? (
            <button type="button" role="menuitem" onClick={go(onCreate)}>
              <Icon name="plus" size={18} />
              New
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The phone's bottom bar, the same on every page: Today, Inbox, My work, Goals, Orchestrate, Sprout, and More. */
export function TabBar({ on, badges, sprout, hub, creates, onPanel, onCreate }: { readonly on: RailPlace | undefined; readonly badges: RailBadges; readonly sprout: ReactNode; readonly hub: boolean; readonly creates: boolean; readonly onPanel: () => void; readonly onCreate: () => void }) {
  const tab = (place: RailPlace, icon: IconName, label: string, badge = 0) => (
    <a href={RAIL[place]} {...(on === place ? { 'aria-current': 'page' as const } : {})}>
      <Icon name={icon} size={20} />
      {tabBadge(badge)}
      <span>{label}</span>
    </a>
  );
  return (
    <nav className="tabbar" aria-label="Main">
      {tab('today', 'home', 'Today')}
      {tab('inbox', 'inbox', 'Inbox', badges.inbox)}
      {tab('mine', 'clock', 'My work')}
      {tab('goals', 'target', 'Goals')}
      {tab('orchestrate', 'road', 'Orchestrate')}
      {sprout}
      <More on={on} agents={badges.agents} hub={hub} creates={creates} onPanel={onPanel} onCreate={onCreate} />
    </nav>
  );
}
