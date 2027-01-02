/**
 * The narrow rail in three parts (VAN-5075): at the top, Today and Inbox,
 * pinned, under the Desk for someone who works a service desk (VAN-5108), with Orchestrate, Goals, and Library scrolling under them; in the
 * middle, Spaces and Sprout (the dock, VAN-5042); at the bottom, Recent;
 * and at the foot the reader's face, whose menu opens Preferences and
 * Admin. On a phone the bottom bar takes its place, five equal places:
 * Today, Inbox, Orchestrate, Sprout, and More, which holds Goals, Library,
 * Admin, Preferences, Vantage's guide, the Spaces sheet, and New.
 * Orchestrate and Goals show once they apply to the reader, unless the
 * reader chose otherwise (VAN-5066 point 2); on a phone Orchestrate moves
 * into More when it does not show, so every place stays a press away, and
 * the Desk takes its place on the bar of someone who works one. Each
 * place's address is one constant.
 */
import { useRef, useState, type ReactNode, useSyncExternalStore } from 'react';
import type { FramePlace } from '../../../hub/src/web/app-page.ts';
import { READER_THEMES, type ReaderTheme } from '../../../hub/src/theme.ts';
import { markSvg } from '../../../render/src/kit.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { badgeNews } from './badge-news-store.ts';
import { PersonFace } from '../kit/marks.tsx';
import { useDismiss } from '../kit/controls.tsx';
import { named } from '../lib/people.ts';
import { send } from '../lib/api.ts';
import type { FrameModel } from '../lib/frame.ts';
import { SPROUT_NAME, SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import { SproutFace } from './sprout-face.tsx';
import { RAIL_NEEDS } from '../../../hub/src/widgets/needs.ts';
import { adminMenu, CONTROL_ROOM } from '../../../hub/src/web/settings-model.ts';
import type { RecentThing } from '../../../hub/src/web/recent-model.ts';
import { RailTip, RailTips } from './rail-tip.tsx';
import { Recent, useMoreBelow } from './recent.tsx';

/** Where each rail place opens. */
export const RAIL = { desk: '/desk', today: '/', inbox: '/inbox', orchestrate: '/orchestrate', goals: '/goals', library: '/library', sprout: SPROUT_PAGE, hub: '/hub', search: '/search', settings: '/settings' } as const;

/** Vantage's own guide, which every reader has. */
const GUIDE_PAGE = '/guide';

export type RailPlace = keyof typeof RAIL;

/** The places the phone's More holds; More is lit on each. */
const IN_MORE: readonly RailPlace[] = ['goals', 'library', 'hub', 'settings'];

/** Whether an address is Sprout's full-screen view or one of its conversations. */
export const atSprout = (path: string): boolean => path === SPROUT_PAGE || path.startsWith(`${SPROUT_PAGE}/`) || path.startsWith(`${SPROUT_PAGE}?`);

/** The rail place a page is, if it is one; a page in a space lights Spaces and its row in the Spaces panel instead, and an admin or preferences page lights the reader's face. */
export function railOf(place: FramePlace, searching: boolean, path = ''): RailPlace | undefined {
  if (searching) return 'search';
  if (atSprout(path)) return 'sprout';
  switch (place.kind) {
    case 'home':
      return 'today';
    case 'service-desk':
      return 'desk';
    case 'inbox':
    case 'mentions':
      return 'inbox';
    case 'goals':
      return 'goals';
    case 'work':
    case 'map':
    case 'runs':
      return 'orchestrate';
    case 'library':
    case 'shared':
    case 'starred':
      return 'library';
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
    <a className="rb" href={RAIL[place]} data-rail={place} {...(on === place ? { 'aria-current': 'page' as const } : {})}>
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

/** Admin from the reader's menu: a press opens the Control room, and the list beside it is Admin's menu (VAN-5075 point 6). */
function AdminItem({ leads, go }: { readonly leads: boolean | undefined; readonly go: () => void }) {
  return (
    <div className="me-sub">
      <a role="menuitem" href={CONTROL_ROOM.href} aria-haspopup="menu" onClick={go}>
        <Icon name="shield" size={15} />
        Admin
        <Icon name="right" size={12} className="k" />
      </a>
      <div className="menu me-fly" role="menu" aria-label="Admin">
        <a role="menuitem" href={CONTROL_ROOM.href} onClick={go}>
          <Icon name={CONTROL_ROOM.icon} size={15} />
          {CONTROL_ROOM.label}
        </a>
        {adminMenu(leads).map((g) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <div className="group caps">{g.title}</div>
            {g.lines.map((l) => (
              <a key={l.href} role="menuitem" href={l.href} onClick={go}>
                <Icon name={l.icon} size={15} />
                {l.label}
              </a>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The reader's face at the rail's foot and what opens from it: Preferences, Admin, their timesheet, tokens, Vantage's guide, view as, the look, sign out, and the release. */
function MeMenu({ frame, on }: { readonly frame: FrameModel; readonly on: RailPlace | undefined }) {
  const u = frame.user;
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ReaderTheme>(u.theme);
  const at = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), at);
  const go = (): void => setOpen(false);
  const fresh = useSyncExternalStore(badgeNews.listen, badgeNews.unseen);
  return (
    <div className="me-menu" ref={at}>
      <button type="button" className="rb" aria-expanded={open} aria-haspopup="menu" aria-label={`${u.name}: preferences, admin, your account, the guide, and sign out`} {...(on === 'settings' || on === 'hub' ? { 'aria-current': 'page' as const } : {})} onClick={() => setOpen(!open)}>
        <span className="ri">
          <PersonFace who={u.who} size="lg" />
          {fresh ? <span className="rb-new" role="img" aria-label="New badges on your page" /> : null}
        </span>
      </button>
      {open ? (
        <div className="menu me-pop open" role="menu" aria-label="You">
          <div className="me-who">
            <b>{named(u.name)}</b>
            {u.email && u.email !== u.name ? <span>{u.email}</span> : null}
          </div>
          <a role="menuitem" href={`/people/${encodeURIComponent(u.id)}`} onClick={go}>
            <Icon name="user" size={15} />
            Your profile
          </a>
          <a role="menuitem" href={RAIL.settings} onClick={go}>
            <Icon name="sliders" size={15} />
            Preferences
          </a>
          {u.hub ? <AdminItem leads={u.leads} go={go} /> : null}
          <a role="menuitem" href="/time" onClick={go}>
            <Icon name="clock" size={15} />
            Timesheet
          </a>
          <a role="menuitem" href="/settings/tokens" onClick={go}>
            <Icon name="key" size={15} />
            Tokens and connections
          </a>
          <a role="menuitem" href={GUIDE_PAGE} onClick={go}>
            <Icon name="help" size={15} />
            Vantage guide
          </a>
          {u.admin ? (
            <a role="menuitem" href={CONTROL_ROOM.href} title="See the hub as someone else sees it, read-only" onClick={go}>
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

/** What the home page is called: Today, or Requests for a reader whose home is what they asked (VAN-3155 point 14). */
const homeName = (facts: FrameModel['shell']['facts']): string => (facts.asker ? 'Requests' : 'Today');

/** The places a reader may keep off the rail. */
type Optional = 'inbox' | 'orchestrate' | 'goals' | 'library';

/**
 * Whether a place shows: the place the reader is on always does; else as
 * the reader picked: always, never, while its badge counts something, or
 * once it applies to them.
 */
export function showsPlace(shell: FrameModel['shell'], place: Optional, on: RailPlace | undefined): boolean {
  if (on === place) return true;
  const pick = shell.prefs[`rail.${place}`] ?? 'show';
  if (pick === 'badged') return place === 'inbox' && shell.badges.inbox > 0;
  if (pick === 'applies') return place !== 'inbox' && place !== 'library' && RAIL_NEEDS[place](shell.facts);
  return pick === 'show';
}

/** The Spaces panel's state as the rail's Spaces button shows it. */
export interface RailSpaces {
  readonly open: boolean;
  /** The page is in a space, so Spaces is where the reader is. */
  readonly within: boolean;
  readonly toggle: () => void;
}

/** The rail beside the Spaces panel. `sprout` is Sprout's button, which opens the dock. */
export function Rail({ frame, on, sprout, spaces, recent, path }: { readonly frame: FrameModel; readonly on: RailPlace | undefined; readonly sprout: ReactNode; readonly spaces: RailSpaces; readonly recent: readonly RecentThing[]; readonly path: string }) {
  const badges = frame.shell.badges;
  const shown = (place: Optional): boolean => showsPlace(frame.shell, place, on);
  const more = useMoreBelow<HTMLDivElement>();
  const lower = [shown('orchestrate') ? <RailLink key="orchestrate" place="orchestrate" icon="road" label="Orchestrate" on={on} badge={badges.agents} says="of your agents at work" /> : null, shown('goals') ? <RailLink key="goals" place="goals" icon="target" label="Goals" on={on} /> : null, shown('library') ? <RailLink key="library" place="library" icon="book" label="Library" on={on} /> : null].filter(Boolean);
  const names = new Map(frame.workspaces.map((w) => [w.slug, w.name]));
  return (
    <RailTips>
      <nav className="rail" aria-label="Main">
        <a className="logo" href={RAIL.today} aria-label={`Vantage, ${homeName(frame.shell.facts)}`} dangerouslySetInnerHTML={{ __html: MARK }} />
        {frame.shell.facts.desk ? <RailLink place="desk" icon="headset" label="Desk" on={on} /> : null}
        <RailLink place="today" icon="home" label={homeName(frame.shell.facts)} on={on} />
        {shown('inbox') ? <RailLink place="inbox" icon="inbox" label="Inbox" on={on} badge={badges.inbox} says="wait on you" /> : null}
        {lower.length ? (
          <div className="rail-more rail-scroll" ref={more}>
            {lower}
          </div>
        ) : null}
        <div className="rail-mid">
          <RailTip
            label={
              <>
                {spaces.open ? 'Hide Spaces' : 'Show Spaces'} <kbd>[</kbd>
              </>
            }
            render={<button type="button" className="rb big" aria-controls="spaces" aria-expanded={spaces.open} data-lit={spaces.open || spaces.within || undefined} onClick={spaces.toggle} />}
          >
            <span className="ri">
              <Icon name="grid" size={20} />
            </span>
            <span className="lbl">Spaces</span>
          </RailTip>
          {sprout}
        </div>
        <Recent things={recent} path={path} spaceName={(slug) => names.get(slug) ?? slug} />
        <div className="foot">
          <MeMenu frame={frame} on={on} />
        </div>
      </nav>
    </RailTips>
  );
}

const tabBadge = (n: number) =>
  n > 0 ? (
    <span className="rb-badge" aria-hidden="true">
      {badgeText(n)}
    </span>
  ) : null;

/** More on the phone's bar: Orchestrate when the bar does not hold it, Goals, Library, the reader's own page, Admin for those who open it, Preferences, and Vantage's guide, then the Spaces sheet and New. */
function More({ me, on, away, hub, creates, onPanel, onCreate }: { readonly me: string; readonly on: RailPlace | undefined; readonly away: boolean; readonly hub: boolean; readonly creates: boolean; readonly onPanel: () => void; readonly onCreate: () => void }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), at);
  const lit = on !== undefined && (IN_MORE.includes(on) || (away && on === 'orchestrate'));
  const go = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const link = (place: RailPlace, icon: IconName, label: string, badge = 0) => (
    <a key={place} role="menuitem" href={RAIL[place]} {...(on === place ? { 'aria-current': 'page' as const } : {})} onClick={() => setOpen(false)}>
      <Icon name={icon} size={18} />
      {label}
      {badge ? <span className="rb-badge">{badgeText(badge)}</span> : null}
    </a>
  );
  return (
    <div className="tb-more" ref={at}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} {...(lit ? { 'aria-current': 'page' as const } : {})} onClick={() => setOpen(!open)}>
        <Icon name="more" size={20} />
        <span>More</span>
      </button>
      {open ? (
        <div className="menu tb-sheet open" role="menu" aria-label="More">
          {away ? link('orchestrate', 'road', 'Orchestrate') : null}
          {link('goals', 'target', 'Goals')}
          {link('library', 'book', 'Library')}
          <a role="menuitem" href={`/people/${encodeURIComponent(me)}`} onClick={() => setOpen(false)}>
            <Icon name="user" size={18} />
            Your profile
          </a>
          {hub ? link('hub', 'shield', 'Admin') : null}
          {link('settings', 'sliders', 'Preferences')}
          <a role="menuitem" href={GUIDE_PAGE} onClick={() => setOpen(false)}>
            <Icon name="help" size={18} />
            Vantage guide
          </a>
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

/** The phone's bottom bar, the same on every page: the Desk for someone who works one, Today, Inbox, Orchestrate (when it shows, and there is no Desk), Sprout, and More. */
export function TabBar({ me, on, shell, sprout, hub, creates, onPanel, onCreate }: { readonly me: string; readonly on: RailPlace | undefined; readonly shell: FrameModel['shell']; readonly sprout: ReactNode; readonly hub: boolean; readonly creates: boolean; readonly onPanel: () => void; readonly onCreate: () => void }) {
  const badges = shell.badges;
  // The bar holds Orchestrate where the rail would show it; its own page keeps it where it was, so the bar does not jump.
  const away = shell.facts.desk !== undefined || !showsPlace(shell, 'orchestrate', undefined);
  const tab = (place: RailPlace, icon: IconName, label: string, badge = 0) => (
    <a key={place} href={RAIL[place]} {...(on === place ? { 'aria-current': 'page' as const } : {})}>
      <Icon name={icon} size={20} />
      {tabBadge(badge)}
      <span>{label}</span>
    </a>
  );
  return (
    <nav className="tabbar" aria-label="Main">
      {shell.facts.desk ? tab('desk', 'headset', 'Desk') : null}
      {tab('today', 'home', homeName(shell.facts))}
      {tab('inbox', 'inbox', 'Inbox', badges.inbox)}
      {away ? null : tab('orchestrate', 'road', 'Orchestrate', badges.agents)}
      {sprout}
      <More me={me} on={on} away={away} hub={hub} creates={creates} onPanel={onPanel} onCreate={onCreate} />
    </nav>
  );
}
