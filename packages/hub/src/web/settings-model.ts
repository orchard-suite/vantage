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
import { MONEY_JOBS, MONEY_LIMITS } from './money-paths.ts';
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

/** A line of Admin's menu. */
export interface AdminLine {
  readonly label: string;
  readonly icon: IconName;
  readonly href: string;
  /** The room it holds whole. */
  readonly room?: AdminPage;
}

/** The Control room, the first page of Admin. */
export const CONTROL_ROOM = { label: 'Control room', icon: 'overview', href: '/hub' } as const satisfies AdminLine;

const sproutLine = (page: Parameters<typeof sproutHref>[0], label: string, icon: IconName): AdminLine => ({ label, icon, href: sproutHref(page) });
const roomLine = (room: AdminPage, label: string, icon: IconName, href: string): AdminLine => ({ label, icon, href, room });

/**
 * Admin's menu past the Control room (VAN-5075 point 6): every admin page
 * once, one press away, in groups that never fold. The menu, the phone's
 * list, the reader's own menu, the palette, and each page's breadcrumb read
 * it. A page that only changes a part of another whole is a tab on that one
 * (`SPROUT_TABS`), never a line.
 */
export const ADMIN_MENU: readonly { readonly title: string; readonly lines: readonly AdminLine[] }[] = [
  {
    title: 'Watch Sprout',
    lines: [
      sproutLine('service/running', 'Running now', 'play'),
      sproutLine('service/plan', 'Plan servers', 'server'),
      sproutLine('service', 'Service', 'monitor'),
      sproutLine('answers', 'Answers', 'chat'),
      sproutLine('failures', 'Failures', 'warn'),
      sproutLine('help', 'Help a person', 'users'),
    ],
  },
  {
    title: 'Set up Sprout',
    lines: [
      sproutLine('voice', 'Voice and rules', 'quote'),
      sproutLine('models', 'Models and computers', 'brain'),
      sproutLine('agents', 'Agents and skills', 'bee'),
      sproutLine('apps', 'Apps and tools', 'spaces'),
      sproutLine('people', 'Rollout waves', 'users'),
      sproutLine('limits', 'Limits for everyone', 'coin'),
      sproutLine('safety', 'Safety', 'shield'),
      sproutLine('versions', 'Versions', 'stack'),
    ],
  },
  {
    title: 'Run the hub',
    lines: [
      roomLine('health', 'Health', 'monitor', '/admin/health'),
      roomLine('jobs', 'Jobs', 'play', '/admin/jobs'),
      { label: 'What jobs cost', icon: 'coin', href: MONEY_JOBS },
      { label: 'Every limit', icon: 'coin', href: MONEY_LIMITS },
      roomLine('connectors', 'Connectors and drift', 'updown', '/admin/connectors'),
      roomLine('keys', 'Keys and secrets', 'key', '/admin/keys'),
      roomLine('workspaces', 'Spaces', 'spaces', '/admin/workspaces'),
      roomLine('changes', 'Changes', 'clock', '/admin/changes'),
      roomLine('friction', 'Friction', 'wrench', '/admin/friction'),
    ],
  },
  {
    title: 'Set up the hub',
    lines: [
      roomLine('hub', 'Hub settings', 'sliders', '/admin/settings'),
      roomLine('records', 'Records and standards', 'book', '/admin/records'),
      roomLine('organization', 'Organization and rules', 'org', '/admin/organization'),
      roomLine('data', 'What is kept', 'layers', '/admin/data'),
      { label: 'Badges', icon: 'star', href: '/admin/badges' },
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

/** The line that holds a room whole. */
export const adminRoom = (room: AdminPage): AdminLine | undefined => LINES.find((l) => l.room === room);

/** The line a path is, or is under: the longest one that starts it, so Running now is its own line and never Service's. */
export const adminLineAt = (path: string): AdminLine | undefined =>
  LINES.filter((l) => path === pathOf(l.href) || path.startsWith(`${pathOf(l.href)}/`)).sort((a, b) => pathOf(b.href).length - pathOf(a.href).length)[0];

/** Whether a path is a line itself, and not something under one. */
export const isAdminLine = (path: string): boolean => LINES.some((l) => pathOf(l.href) === path);

/** What waits on an admin on a page of the menu: how many, and of what. */
export interface AdminCount {
  readonly n: number;
  readonly says: string;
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
