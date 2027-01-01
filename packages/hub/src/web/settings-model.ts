/**
 * Preferences has one nav (VAN-5017, named so by VAN-5075 point 5): the
 * reader's account (General, Notifications, Tokens and connections, Your
 * jobs), the spaces they own (each one's settings). Every preferences page
 * carries it in its model, and the app draws the page's body beside it, so
 * the nav is the same on each. Where the hub runs Sprout, Your Sprout comes
 * first, with its own pages under it (VAN-5096). An admin page carries Admin's nav in its
 * place (VAN-5075 point 6): the Control room, where an admin's answers all
 * are (VAN-5048), then every other admin page in one flat list. On a phone
 * the preferences nav gives way to the page, and /settings lists it instead;
 * Admin's becomes one list to pick a page from.
 */
import type { IconName } from './icons.ts';
import type { Room } from '../roles.ts';
import { MONEY_ITEMS, MONEY_JOBS, MONEY_LIMITS } from './money-paths.ts';
import { sproutHref } from './sprout-paths.ts';

export type AccountPage = 'menu' | 'sprout' | 'preferences' | 'notifications' | 'tokens' | 'agents' | 'jobs';
/** An admin room is a row of the roles table (VAN-2034). */
export type AdminPage = Room;
/** Where a settings page sits in the nav: an account page, a space's settings by slug, or an admin page: the Control room or a room. */
export type SettingsOn = { readonly account: AccountPage } | { readonly space: string } | { readonly admin: AdminPage | 'control' };

/** Your Sprout, the first line of the nav (VAN-5096): what the reader's own Sprout knows and how it talks and writes. */
export const YOUR_SPROUT = { label: 'Your Sprout', href: '/settings/sprout', line: 'What it knows, how it talks to you, how it writes as you' } as const;

export const ACCOUNT_LINKS: readonly (readonly [Exclude<AccountPage, 'menu' | 'sprout'>, string, IconName, string])[] = [
  ['preferences', 'General', 'sliders', '/settings/preferences'],
  ['notifications', 'Notifications', 'bell', '/settings/notifications'],
  ['tokens', 'Tokens', 'link', '/settings/tokens'],
  ['agents', 'Agents', 'bee', '/settings/agents'],
  ['jobs', 'Your jobs', 'play', '/settings/jobs'],
];

/** A page of Admin under a line of its menu: the line's own first, then each beside it. */
export interface AdminTab {
  readonly label: string;
  readonly href: string;
  /** The room it holds whole. */
  readonly room?: AdminPage;
}

/** A line of Admin's menu. */
export interface AdminLine extends AdminTab {
  readonly icon: IconName;
  /** The pages it holds, where it is more than one: each has an address of its own, and the first is the line's. */
  readonly tabs?: readonly AdminTab[];
}

/** The Control room, the first page of Admin. */
export const CONTROL_ROOM = { label: 'Control room', icon: 'overview', href: '/hub' } as const satisfies AdminLine;

const sproutTab = (page: Parameters<typeof sproutHref>[0], label: string): AdminTab => ({ label, href: sproutHref(page) });
const sproutLine = (page: Parameters<typeof sproutHref>[0], label: string, icon: IconName): AdminLine => ({ ...sproutTab(page, label), icon });
const roomLine = (room: AdminPage, label: string, icon: IconName, href: string): AdminLine => ({ label, icon, href, room });
/** A line of several pages, which opens on the first. */
const tabbed = (label: string, icon: IconName, tabs: readonly [AdminTab, ...AdminTab[]]): AdminLine => ({ label, icon, href: tabs[0].href, tabs });

/**
 * Admin's menu past the Control room (VAN-5075 point 6, VAN-5048): what
 * agents get, how it runs, and the organization, one press away, in groups
 * that never fold. The menu, the phone's list, the reader's own menu, the
 * palette, and each page's breadcrumb read it. Pages that answer one
 * question are the tabs of one line, each at an address of its own; a page
 * that only changes a part of another whole is a tab on that one
 * (`SPROUT_TABS`), and no line either.
 */
export const ADMIN_MENU: readonly { readonly title: string; readonly lines: readonly AdminLine[] }[] = [
  {
    title: 'What agents get',
    lines: [
      sproutLine('voice', 'Instructions', 'quote'),
      sproutLine('apps', 'Tools', 'spaces'),
      sproutLine('agents', 'Agents and skills', 'bee'),
      sproutLine('models', 'Models and computers', 'brain'),
      tabbed('Limits', 'coin', [sproutTab('limits', 'Limits for everyone'), { label: 'Every limit', href: MONEY_LIMITS }, { label: 'By work item', href: MONEY_ITEMS }]),
      sproutLine('safety', 'Safety', 'shield'),
    ],
  },
  {
    title: 'How it runs',
    lines: [
      roomLine('health', 'Health', 'monitor', '/admin/health'),
      tabbed('Servers', 'server', [sproutTab('service/running', 'Running now'), sproutTab('service/plan', 'Plan servers'), sproutTab('service', 'Service')]),
      tabbed('Quality', 'warn', [sproutTab('answers', 'Answers'), sproutTab('failures', 'Failures'), { label: 'Friction', href: '/admin/friction', room: 'friction' }]),
      { ...roomLine('jobs', 'Jobs', 'play', '/admin/jobs'), tabs: [{ label: 'Jobs', href: '/admin/jobs', room: 'jobs' }, { label: 'What jobs cost', href: MONEY_JOBS }] },
      tabbed('Releases', 'stack', [sproutTab('versions', 'Versions'), sproutTab('people', 'Rollout waves')]),
    ],
  },
  {
    title: 'The organization',
    lines: [
      roomLine('organization', 'People and rules', 'org', '/admin/organization'),
      roomLine('workspaces', 'Spaces', 'spaces', '/admin/workspaces'),
      roomLine('records', 'Records and standards', 'book', '/admin/records'),
      roomLine('connectors', 'Connectors', 'updown', '/admin/connectors'),
      roomLine('keys', 'Keys and secrets', 'key', '/admin/keys'),
      roomLine('changes', 'Changes', 'clock', '/admin/changes'),
      roomLine('data', 'What is kept', 'layers', '/admin/data'),
      { ...roomLine('hub', 'Hub settings', 'sliders', '/admin/settings'), tabs: [{ label: 'Hub settings', href: '/admin/settings', room: 'hub' }, { label: 'Badges', href: '/admin/badges' }] },
    ],
  },
];

/** The rooms whoever looks after a team opens beside the Control room, each narrowed to what they lead (VAN-5048 point 8). */
const TEAM_ROOMS: ReadonlySet<AdminPage | undefined> = new Set<AdminPage>(['records', 'organization']);
const TEAM_MENU: typeof ADMIN_MENU = [{ title: 'Your team', lines: ADMIN_MENU.flatMap((g) => g.lines.filter((l) => TEAM_ROOMS.has(l.room))) }];
/** The menu past the Control room: all of it for a system role, and only the pages that open to them for whoever looks after a team. */
export const adminMenu = (leads: boolean | undefined): typeof ADMIN_MENU => (leads ? TEAM_MENU : ADMIN_MENU);

const LINES: readonly AdminLine[] = [CONTROL_ROOM, ...ADMIN_MENU.flatMap((g) => g.lines)];
const pathOf = (href: string): string => href.split('?')[0]!;
/** The pages a line holds: itself, where it is one. */
export const pagesOf = (l: AdminLine): readonly AdminTab[] => l.tabs ?? [l];

/** The page that holds a room whole. */
export const adminRoom = (room: AdminPage): AdminTab | undefined => LINES.flatMap(pagesOf).find((t) => t.room === room);

/** The line a path is, or is under: the one whose page starts it with the most, so Running now is never Service's alone. */
export const adminLineAt = (path: string): AdminLine | undefined =>
  LINES.flatMap((line) => pagesOf(line).map((t) => ({ line, at: pathOf(t.href) })))
    .filter((x) => path === x.at || path.startsWith(`${x.at}/`))
    .sort((a, b) => b.at.length - a.at.length)[0]?.line;

/** Whether a path is a line itself, and not something under one or a tab beside it. */
export const isAdminLine = (path: string): boolean => LINES.some((l) => pathOf(l.href) === path);

/** The tabs over a page that is one of a line's several; none on a page under one of them. */
export const tabsAt = (path: string): readonly (AdminTab & { readonly on: boolean })[] | undefined => {
  const line = LINES.find((l) => l.tabs?.some((t) => pathOf(t.href) === pathOf(path)));
  return line?.tabs?.map((t) => ({ ...t, on: pathOf(t.href) === pathOf(path) }));
};

/** What waits on an admin on a page of the menu: how many, and of what. */
export interface AdminCount {
  readonly n: number;
  readonly says: string;
}

/** What waits on every page a line holds. */
export function countAt(l: AdminLine, counts: Readonly<Record<string, AdminCount>> | undefined): AdminCount | undefined {
  const all = pagesOf(l).flatMap((t) => counts?.[t.href] ?? []);
  return all.length ? { n: all.reduce((n, c) => n + c.n, 0), says: all.map((c) => c.says).join(', ') } : undefined;
}

/** What each account page holds, in a line, for the Settings home. */
export const ACCOUNT_LINE: Readonly<Record<Exclude<AccountPage, 'menu' | 'sprout'>, string>> = {
  preferences: 'The look, density, dates, names, start page, and your deputy',
  notifications: 'What reaches your email, and what waits in the Inbox',
  tokens: 'Your agents, tokens, apps, and how to connect an agent',
  agents: 'Every agent in the hub as a member: whom it acts for, where it runs, and how it stands',
  jobs: 'The agent jobs that work for you or in your spaces, and their switches',
};

/** The Settings home: every page in the nav's order, and every space the reader owns, not only the first few the nav names. */
export interface SettingsHomeModel {
  readonly owned: readonly { readonly slug: string; readonly name: string }[];
}

export const spaceSettingsHref = (slug: string): string => `/settings/spaces/${encodeURIComponent(slug)}`;
/** Where a team space keeps the voice it publishes in (VAN-5097). */
export const teamVoiceHref = (slug: string): string => `${spaceSettingsHref(slug)}/voice`;

/** One of the page's own sections, linked under its line in the nav. */
export interface SettingsSection {
  readonly label: string;
  readonly id: string;
  /** The page it is, when it is one of its own and not a part of this one. */
  readonly href?: string;
  /** It is the page on screen. */
  readonly on?: true;
}

/** The nav beside a settings page, and how wide the page's body runs. */
export interface SettingsNavModel {
  readonly on: SettingsOn;
  readonly sections: readonly SettingsSection[];
  /** The spaces the nav names: the reader's own team spaces, and the open one when another person owns it. */
  readonly spaces: readonly { readonly slug: string; readonly name: string }[];
  /** Owned spaces past the ones it names. */
  readonly more: number;
  /** A wide body, for tables and charts. */
  readonly wide: boolean;
  /** An admin room the reader only reads (VAN-2034): what the page says of it. Its acts are off. */
  readonly reads?: string;
  /** On an admin page: the reader looks after a team, so the menu holds only what opens to them. */
  readonly leads?: true;
  /** On an admin page: the line of the menu it is, or is under. */
  readonly at?: string;
  /** On an admin page: what waits on each page of the menu, by the line's address. */
  readonly counts?: Readonly<Record<string, AdminCount>>;
}

/** Whether two places in the nav are the same. */
export const sameOn = (a: SettingsOn, b: SettingsOn): boolean => JSON.stringify(a) === JSON.stringify(b);
