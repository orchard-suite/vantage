/**
 * Settings has one nav (VAN-5017): the reader's account (Preferences,
 * Notifications, Tokens and connections, Your jobs), the spaces they own
 * (each one's settings), then Admin for org admins. Every settings and
 * admin page carries it in its model, and the app draws the page's body
 * beside it, so the nav is the same on each. On a phone the nav gives way
 * to the page; /settings lists it instead.
 */
import type { IconName } from './icons.ts';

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
  readonly admin: boolean;
  /** A wide body, for tables and charts. */
  readonly wide: boolean;
}

/** Whether two places in the nav are the same. */
export const sameOn = (a: SettingsOn, b: SettingsOn): boolean => JSON.stringify(a) === JSON.stringify(b);
