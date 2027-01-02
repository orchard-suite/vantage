/**
 * The Hub settings room at /admin/settings (VAN-5048 point 4), by tab: the
 * hub's own approvals, keeping, and Sprout caps, which a change shows who
 * it touches before it saves; the workspaces pinned for everyone (VAN-5012);
 * who the organization's notices reach (VAN-6004); the defaults for
 * everyone's preferences; how work items are written (VAN-3150); and what
 * each empty spot says (VAN-5066). What
 * only the deployment sets is listed under the hub's own, read only.
 */
import type { Config } from '../config.ts';
import type { ReportsTo } from '../admin-desk/desk.ts';
import type { FavoritesSetting } from '../favorites/model.ts';
import type { NoticesSetting } from '../notify/reach.ts';
import type { Prefs, PrefName } from '../prefs/model.ts';
import type { Writing } from '../writing/settings.ts';
import type { EmptyChanges } from '../widgets/empty.ts';
import type { ViewTab } from './view-tabs.ts';
import type { TeamVoiceModel } from './your-sprout.ts';
import type { Footprint } from './admin-data.ts';
import { settingsOf, type HubPolicy, type HubSettings, type PolicyKey } from '../hub-settings.ts';
import { CHAT_ALOUD, CHAT_ALOUD_WORDS, CHAT_FOLDS, CHAT_FOLDS_WORDS, CHAT_TOOLS, CHAT_TOOLS_WORDS } from '../sprout/chat-view.ts';
import { APPROVAL_RULE } from './admin-work.ts';
import { clockOf } from '../day.ts';
import { nextFire } from '../worker/cron.ts';

export const HUB_SETTINGS_ROOM = '/admin/settings';
export const HUB_SETTINGS_TABS = ['policy', 'pins', 'notices', 'defaults', 'writing', 'empty'] as const;
export type HubSettingsTab = (typeof HUB_SETTINGS_TABS)[number];

const TAB_WORDS: Readonly<Record<HubSettingsTab, string>> = {
  policy: 'Approvals and limits',
  pins: 'Pinned',
  notices: 'Notices',
  defaults: 'Defaults',
  writing: 'Writing',
  empty: 'Empty spots',
};

export const hubSettingsHref = (tab: HubSettingsTab): string => (tab === 'policy' ? HUB_SETTINGS_ROOM : `${HUB_SETTINGS_ROOM}?tab=${tab}`);

/** What only the deployment sets, read here. */
export type DeploymentRules = Pick<Config, 'TEAM_WORKSPACES' | 'GUEST_LINKS' | 'SIGN_IN_GROUPS' | 'AI_BASE_URL' | 'AI_MODEL' | 'TIME_ZONE' | 'REVIEW_CRON'>;

type Choice = { readonly value: string | boolean; readonly label: string };

/** One preference an organization sets a default for: its words, its choices, and the organization's pick, or null where it follows the hub. */
export interface DefaultRow {
  readonly name: PrefName;
  readonly label: string;
  readonly choices: readonly Choice[];
  readonly set: string | boolean | null;
  /** The hub's own value, as its choice reads. */
  readonly fallback: string;
}

export interface AdminHubModel {
  readonly tab: HubSettingsTab;
  readonly tabs: readonly ViewTab[];
  /** The hub's own settings, the deployment's values beside them, and the values that still follow the deployment. */
  readonly policy: { readonly settings: HubSettings; readonly deployment: HubSettings; readonly follows: readonly PolicyKey[]; readonly url: string };
  readonly favorites: FavoritesSetting;
  /** Every workspace a pin may name: enabled ones, team workspaces first, by name. */
  readonly targets: readonly { readonly slug: string; readonly name: string }[];
  readonly notices: NoticesSetting;
  /** Where Tell an admin sends what people report, by slug, and every space it may name. */
  readonly reports: { readonly to?: string; readonly places: readonly { readonly slug: string; readonly name: string }[] };
  readonly defaults: readonly DefaultRow[];
  readonly writing: Writing;
  /** The organization's publishing voice, on the Writing tab (VAN-5097). */
  readonly voice?: TeamVoiceModel;
  /** The writing differs from the house defaults. */
  readonly custom: boolean;
  /** What this estate changed of the words empty spots say. */
  readonly empty: EmptyChanges;
  /** What only the deployment sets. */
  readonly rules: readonly (readonly [string, string])[];
}

const shown: readonly Choice[] = [
  { value: 'show', label: 'Shown' },
  { value: 'hide', label: 'Hidden' },
];
const badged: readonly Choice[] = [{ value: 'show', label: 'Shown' }, { value: 'badged', label: 'Shown while it holds something' }, { value: 'hide', label: 'Hidden' }];
const applies: readonly Choice[] = [{ value: 'applies', label: 'Shown once it applies to the person' }, { value: 'show', label: 'Always shown' }, { value: 'hide', label: 'Hidden' }];

/** The preferences an organization may set for everyone, in the order Preferences shows them. */
const DEFAULTS: readonly (readonly [PrefName, string, readonly Choice[]])[] = [
  ['start.page', 'What opening the hub shows', [{ value: 'today', label: 'Today' }, { value: 'inbox', label: 'Inbox' }, { value: 'orchestrate', label: 'Orchestrate' }, { value: 'desk', label: 'The Desk, for someone who works a service desk' }]],
  ['inbox.view', 'How the Inbox shows', [{ value: 'inbox', label: 'The list beside the open card' }, { value: 'focus', label: 'The card alone' }, { value: 'list', label: 'The list alone' }]],
  ['badge.counts', "What the Inbox's badge counts", [{ value: 'asks', label: 'Asks alone' }, { value: 'all', label: 'Asks and upkeep' }]],
  ['look.density', 'How tall rows are', [{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]],
  ['look.read', 'How wide a page of text grows', [{ value: 'comfortable', label: 'Comfortable' }, { value: 'wide', label: 'Wide' }, { value: 'full', label: 'Full' }]],
  ['rail.inbox', 'Inbox in the rail', badged],
  ['rail.orchestrate', 'Orchestrate in the rail', applies],
  ['rail.goals', 'Goals in the rail', applies],
  ['rail.library', 'Library in the rail', shown],
  ['panel.starred', 'Starred in the Spaces panel', shown],
  ['bar.pulse', "The hub's pulse in the top bar", shown],
  ['spaces.open', 'The Spaces panel', [{ value: true, label: 'Open' }, { value: false, label: 'Folded away' }]],
  ['dates.form', 'How a time reads', [{ value: 'relative', label: '3h ago' }, { value: 'month', label: 'Month and day' }, { value: 'year', label: 'Year first' }, { value: 'day', label: 'Day first' }]],
  ['dates.clock', 'Clock', [{ value: '12', label: '12 hour' }, { value: '24', label: '24 hour' }]],
  ['week.start', 'A week starts on', [{ value: 'monday', label: 'Monday' }, { value: 'sunday', label: 'Sunday' }]],
  ['names.show', 'How a person reads in a row', [{ value: 'full', label: 'Full name' }, { value: 'first', label: 'First name' }, { value: 'face', label: 'Face alone' }]],
  ['keys.hints', 'Keys beside each act', [{ value: true, label: 'Shown' }, { value: false, label: 'Hidden' }]],
];

/** The chat's, where the hub runs Sprout. */
const CHAT_DEFAULTS: typeof DEFAULTS = [
  ['sprout.tools', "Sprout's steps in the chat", CHAT_TOOLS.map((value) => ({ value, label: CHAT_TOOLS_WORDS[value] }))],
  ['sprout.fold', 'What a finished turn folds', CHAT_FOLDS.map((value) => ({ value, label: CHAT_FOLDS_WORDS[value] }))],
  ['sprout.aloud', 'What a screen reader hears of a turn', CHAT_ALOUD.map((value) => ({ value, label: CHAT_ALOUD_WORDS[value] }))],
];

function defaultRows(org: Partial<Prefs>, hub: Prefs, sprout: boolean): DefaultRow[] {
  return [...DEFAULTS, ...(sprout ? CHAT_DEFAULTS : [])].map(([name, label, choices]) => {
    const set = org[name];
    const own = hub[name];
    return { name, label, choices, set: typeof set === 'string' || typeof set === 'boolean' ? set : null, fallback: choices.find((c) => c.value === own)?.label ?? String(own) };
  });
}

/** When the nightly review runs, as the cron reads it in the hub's zone, and its next run. */
function reviewRule(p: DeploymentRules, now: number): string {
  const next = nextFire(p.REVIEW_CRON, new Date(now));
  return `${p.REVIEW_CRON}, ${next ? `next ${clockOf(next)}` : 'never in the next four years'}`;
}

function deploymentRules(p: DeploymentRules, now: number): [string, string][] {
  return [
    ['Team spaces', p.TEAM_WORKSPACES === 'everyone' ? 'Anyone signed in may make one' : 'Admins and the people you let'],
    ['Approving work', APPROVAL_RULE],
    ['Guest links', p.GUEST_LINKS ? 'Allowed' : 'Off on this hub'],
    ['AI diagrams from words', p.AI_BASE_URL ? `On, with ${p.AI_MODEL ?? 'the default model'}` : 'Off on this hub'],
    ['Time zone', `${p.TIME_ZONE}: days, months, and schedules count in it`],
    ['Nightly review', reviewRule(p, now)],
    ['Who signs in', p.SIGN_IN_GROUPS.length ? p.SIGN_IN_GROUPS.join(', ') : 'Anyone the identity provider signs in'],
  ];
}

export interface HubSettingsFacts {
  readonly tab: HubSettingsTab;
  readonly footprint: Footprint;
  readonly config: DeploymentRules & HubPolicy;
  readonly policy: HubPolicy;
  readonly follows: readonly PolicyKey[];
  readonly favorites: FavoritesSetting;
  readonly notices: NoticesSetting;
  readonly reports: ReportsTo;
  readonly orgPrefs: Partial<Prefs>;
  readonly hubPrefs: Prefs;
  /** Whether this hub runs Sprout, whose chat has defaults of its own. */
  readonly sprout: boolean;
  readonly writing: Writing;
  readonly custom: boolean;
  readonly empty: EmptyChanges;
  readonly voice?: TeamVoiceModel;
}

/** The room's tabs, and beside them the badges, a page of its own (VAN-5048). */
export const hubSettingsTabs = (on: HubSettingsTab | 'badges'): readonly ViewTab[] => [...HUB_SETTINGS_TABS.map((id) => ({ label: TAB_WORDS[id], href: hubSettingsHref(id), current: id === on })), { label: 'Badges', href: '/admin/badges', current: on === 'badges' }];

export function adminHubModel(f: HubSettingsFacts, now = Date.now()): AdminHubModel {
  return {
    tab: f.tab,
    tabs: hubSettingsTabs(f.tab),
    policy: { settings: settingsOf(f.policy), deployment: settingsOf(f.config), follows: f.follows, url: '/api/v1/admin/hub-settings' },
    favorites: f.favorites,
    targets: f.footprint.workspaces
      .filter((w) => !w.disabledAt)
      .sort((a, b) => Number(a.kind === 'personal') - Number(b.kind === 'personal') || a.name.localeCompare(b.name))
      .map((w) => ({ slug: w.slug, name: w.name })),
    notices: f.notices,
    reports: { ...(f.reports.to ? { to: f.reports.to.slug } : {}), places: f.reports.places.map((w) => ({ slug: w.slug, name: w.name })) },
    ...(f.voice ? { voice: f.voice } : {}),
    defaults: defaultRows(f.orgPrefs, f.hubPrefs, f.sprout),
    writing: f.writing,
    custom: f.custom,
    empty: f.empty,
    rules: deploymentRules(f.config, now),
  };
}
