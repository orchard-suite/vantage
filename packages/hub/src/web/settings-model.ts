/**
 * Preferences has one nav (VAN-5017, named so by VAN-5075 point 5): the
 * reader's account (General, Notifications, Tokens and connections, Your
 * jobs), the spaces they own (each one's settings). Every preferences page
 * carries it in its model, and the app draws the page's body beside it, so
 * the nav is the same on each. Where the hub runs Sprout, Your Sprout comes
 * first, with its own pages under it (VAN-5096). An admin page carries Admin's nav in its
 * place (VAN-5075 point 6): the Control room, where an admin's answers all
 * are, then what is set for everyone (VAN-5048). On a phone the preferences
 * nav gives way to the page, and /settings lists it instead; Admin's becomes
 * one list to pick a page from.
 */
import type { IconName } from './icons.ts';
import type { Room } from '../roles.ts';
import { MONEY_JOBS, MONEY_LIMITS } from './money-paths.ts';
import { SPROUT_NAV, sproutHref } from './sprout-paths.ts';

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
  ['agents', 'Agents', 'bot', '/settings/agents'],
  ['jobs', 'Your jobs', 'play', '/settings/jobs'],
];

/** The admin pages that hold one kind of thing whole, each opened from the Control room and by name in the palette. */
export const ADMIN_LINKS: readonly (readonly [AdminPage, string, IconName, string])[] = [
  ['keys', 'Keys and secrets', 'key', '/admin/keys'],
  ['workspaces', 'Workspaces', 'spaces', '/admin/workspaces'],
  ['organization', 'Organization', 'org', '/admin/organization'],
  ['records', 'Records and standards', 'book', '/admin/records'],
  ['jobs', 'Jobs', 'play', '/admin/jobs'],
  ['health', 'Health', 'monitor', '/admin/health'],
  ['friction', 'Friction', 'wrench', '/admin/friction'],
  ['data', 'Data lifecycle', 'layers', '/admin/data'],
  ['connectors', 'Connectors and drift', 'updown', '/admin/connectors'],
  ['changes', 'Changes', 'clock', '/admin/changes'],
  ['hub', 'Hub settings', 'sliders', '/admin/settings'],
];

export interface SetupLink {
  readonly label: string;
  readonly icon: IconName;
  readonly href: string;
}

/** What is set once for everyone (VAN-5048): the foot of the Control room and Admin's nav both list it. */
export const ADMIN_SETUP: readonly { readonly title: string; readonly links: readonly SetupLink[] }[] = [
  {
    title: 'For everyone',
    links: [
      { label: 'Hub settings', icon: 'sliders', href: '/admin/settings' },
      { label: 'Records and standards', icon: 'book', href: '/admin/records' },
      { label: 'Organization and rules', icon: 'org', href: '/admin/organization' },
      { label: 'What is kept', icon: 'layers', href: '/admin/data' },
      { label: 'Badges', icon: 'star', href: '/admin/badges' },
    ],
  },
  {
    title: 'Sprout',
    links: [
      { label: 'Voice and rules', icon: 'quote', href: sproutHref('voice') },
      { label: 'Models and computers', icon: 'brain', href: sproutHref('models') },
      { label: 'Agents and skills', icon: 'bot', href: sproutHref('agents') },
      { label: 'Rollout waves', icon: 'users', href: sproutHref('people') },
      { label: 'Limits for everyone', icon: 'coin', href: sproutHref('limits') },
      { label: 'Safety', icon: 'shield', href: sproutHref('safety') },
      { label: 'Versions', icon: 'stack', href: sproutHref('versions') },
    ],
  },
];

/** Every admin page past the Control room, once each, for the palette. */
export const ADMIN_PAGES: readonly SetupLink[] = [
  ...new Map(
    [
      ...ADMIN_LINKS.map(([, label, icon, href]): SetupLink => ({ label, icon, href })),
      ...ADMIN_SETUP.flatMap((g) => g.links),
      { label: 'What jobs cost', icon: 'coin' as const, href: MONEY_JOBS },
      { label: 'Every limit', icon: 'coin' as const, href: MONEY_LIMITS },
      ...SPROUT_NAV.flatMap(([, pages]) => pages.map(([page, label]): SetupLink => ({ label: `Sprout, ${label.charAt(0).toLowerCase()}${label.slice(1)}`, icon: 'chat', href: sproutHref(page) }))),
    ]
      .reverse()
      .map((l) => [l.href, l] as const),
  ).values(),
].reverse();

/** The Control room, the first page of Admin. */
export const CONTROL_ROOM = { label: 'Control room', icon: 'overview', href: '/hub' } as const satisfies { readonly label: string; readonly icon: IconName; readonly href: string };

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
  /** On an admin page: its path, so the nav marks the line it is, or is under. */
  readonly at?: string;
}

/** Whether two places in the nav are the same. */
export const sameOn = (a: SettingsOn, b: SettingsOn): boolean => JSON.stringify(a) === JSON.stringify(b);
