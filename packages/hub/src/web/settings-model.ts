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
export type AdminPage = 'overview' | 'people' | 'workspaces' | 'access' | 'governance' | 'writing' | 'revisions' | 'spend' | 'jobs' | 'sprout' | 'tools' | 'load' | 'flows' | 'hub';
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
  ['writing', 'Writing', 'pen', '/admin/writing'],
  ['revisions', 'Model use', 'chart', '/admin/revisions'],
  ['spend', 'Agent spend', 'coin', '/admin/spend'],
  ['jobs', 'Jobs', 'play', '/admin/jobs'],
  ['sprout', 'Sprout', 'bot', '/admin/sprout'],
  ['tools', "Sprout's tools", 'wrench', '/admin/tools'],
  ['load', 'Load', 'monitor', '/admin/load'],
  ['flows', 'Connectors and publications', 'updown', '/admin/flows'],
  ['hub', 'Hub settings', 'sliders', '/admin/settings'],
];

/** What each account page holds, in a line, for the Settings home. */
export const ACCOUNT_LINE: Readonly<Record<Exclude<AccountPage, 'menu'>, string>> = {
  preferences: 'The look, density, dates, names, start page, and your deputy',
  notifications: 'What reaches your email, and what waits on the Desk',
  tokens: 'Your agents, tokens, apps, and how to connect an agent',
  jobs: 'The agent jobs that work for you or in your spaces, and their switches',
};

/** What each admin section holds, in a line. */
export const ADMIN_LINE: Readonly<Record<AdminPage, string>> = {
  overview: 'What needs an admin first, and how the hub is used',
  people: 'Everyone who signed in, and what they own',
  workspaces: 'Every workspace, by what it holds on disk',
  access: 'Who reads what, view as someone, guests',
  governance: 'Findings, who rules each workspace, records waiting',
  writing: 'How work items are written, and what a writer is warned about',
  revisions: 'What the hub model spent, against its limits',
  spend: 'What agents\' work cost, by agent and by space',
  jobs: 'Install agent jobs into workspaces, and what each one spends',
  sprout: 'What Sprout runs on and may do, its instructions and skills, what it cost, and its health',
  tools: "Turn a person's outside tools on for everyone, and install a team's into a workspace",
  load: 'What the hub spends its time on and holds, with budgets',
  flows: 'What comes in through connectors and goes out in publications',
  hub: 'Organization pins and how the deployment is set',
};

/** The Settings home: every page in the nav's order, and every space the reader owns, not only the first few the nav names. */
export interface SettingsHomeModel {
  readonly admin: boolean;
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
  readonly admin: boolean;
  /** A wide body, for tables and charts. */
  readonly wide: boolean;
}

/** Whether two places in the nav are the same. */
export const sameOn = (a: SettingsOn, b: SettingsOn): boolean => JSON.stringify(a) === JSON.stringify(b);
