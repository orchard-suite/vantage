/**
 * Settings has one nav (VAN-5017): the reader's account (Preferences,
 * Notifications, Tokens and connections, Your jobs), the spaces they own
 * (each one's settings). Every settings page carries it in its model, and
 * the app draws the page's body beside it, so the nav is the same on each.
 * An admin room (VAN-5048) carries the Hub's rooms in its place, under a
 * way back to the Control room. On a phone the nav gives way to the page;
 * /settings lists it instead.
 */
import type { IconName } from './icons.ts';
import type { Room } from '../roles.ts';

export type AccountPage = 'menu' | 'preferences' | 'notifications' | 'tokens' | 'jobs';
/** An admin room is a row of the roles table (VAN-2034). */
export type AdminPage = Room;
/** Where a settings page sits in the nav: an account page, a space's settings by slug, or an admin section. */
export type SettingsOn = { readonly account: AccountPage } | { readonly space: string } | { readonly admin: AdminPage };

export const ACCOUNT_LINKS: readonly (readonly [Exclude<AccountPage, 'menu'>, string, IconName, string])[] = [
  ['preferences', 'Preferences', 'sun', '/settings/preferences'],
  ['notifications', 'Notifications', 'bell', '/settings/notifications'],
  ['tokens', 'Tokens and connections', 'link', '/settings/tokens'],
  ['jobs', 'Your jobs', 'play', '/settings/jobs'],
];

/** The Hub's rooms, each a page an admin opens from the Control room's boxes. */
export const ADMIN_LINKS: readonly (readonly [AdminPage, string, IconName, string])[] = [
  ['people', 'People and agents', 'users', '/admin/people-and-agents'],
  ['keys', 'Keys and secrets', 'key', '/admin/keys'],
  ['workspaces', 'Workspaces', 'spaces', '/admin/workspaces'],
  ['organization', 'Organization', 'org', '/admin/organization'],
  ['records', 'Records and standards', 'book', '/admin/records'],
  ['money', 'Money', 'coin', '/admin/money'],
  ['jobs', 'Jobs', 'play', '/admin/jobs'],
  ['sprout', 'Sprout', 'bot', '/admin/sprout'],
  ['health', 'Health', 'monitor', '/admin/health'],
  ['data', 'Data lifecycle', 'layers', '/admin/data'],
  ['connectors', 'Connectors and drift', 'updown', '/admin/connectors'],
  ['changes', 'Changes', 'clock', '/admin/changes'],
  ['hub', 'Hub settings', 'sliders', '/admin/settings'],
];

/** What each account page holds, in a line, for the Settings home. */
export const ACCOUNT_LINE: Readonly<Record<Exclude<AccountPage, 'menu'>, string>> = {
  preferences: 'The look, density, dates, names, start page, and your deputy',
  notifications: 'What reaches your email, and what waits in the Inbox',
  tokens: 'Your agents, tokens, apps, and how to connect an agent',
  jobs: 'The agent jobs that work for you or in your spaces, and their switches',
};

/** The Settings home: every page in the nav's order, and every space the reader owns, not only the first few the nav names. */
export interface SettingsHomeModel {
  readonly owned: readonly { readonly slug: string; readonly name: string }[];
}

export const spaceSettingsHref = (slug: string): string => `/settings/spaces/${encodeURIComponent(slug)}`;

/** One of the page's own sections, linked under its line in the nav. */
export interface SettingsSection {
  readonly label: string;
  readonly id: string;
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
}

/** Whether two places in the nav are the same. */
export const sameOn = (a: SettingsOn, b: SettingsOn): boolean => JSON.stringify(a) === JSON.stringify(b);
