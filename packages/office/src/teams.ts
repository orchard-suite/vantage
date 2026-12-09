/**
 * The Teams app that puts Sprout in a tab of its own (VAN-5030 point 4, the
 * second door). Like the Office add-in, it is written for one hub: the
 * tab's page is the hub's own, and its id is made from the hub's address.
 * The hub serves the app as a package an admin or a person uploads to
 * Teams: this manifest and its two icons, zipped.
 */
import { hubGuid } from './manifest.ts';

/** Where the hub serves the tab, the popup that signs a person in to it, and the app's package. */
export const TEAMS_TAB_PATH = '/teams/tab';
export const TEAMS_SIGN_IN_PATH = '/teams/signed-in';
export const TEAMS_APP_PATH = '/teams/sprout.zip';
/** The schema the manifest follows: a personal tab, which Teams also shows in Outlook and the Microsoft 365 app. */
export const TEAMS_SCHEMA = '1.17';
/** The icons' names inside the package. Teams wants a 192 pixel color icon and a 32 pixel white outline. */
export const TEAMS_ICONS = { color: 'color.png', outline: 'outline.png' } as const;

/** The app's id: the same every time for one hub, and never the add-in's. */
export const teamsAppId = (publicUrl: string): string => hubGuid('vantage-teams-app', publicUrl);

export interface TeamsManifest {
  readonly $schema: string;
  readonly manifestVersion: string;
  readonly version: string;
  readonly id: string;
  readonly developer: { readonly name: string; readonly websiteUrl: string; readonly privacyUrl: string; readonly termsOfUseUrl: string };
  readonly name: { readonly short: string; readonly full: string };
  readonly description: { readonly short: string; readonly full: string };
  readonly icons: typeof TEAMS_ICONS;
  readonly accentColor: string;
  readonly staticTabs: readonly { readonly entityId: string; readonly name: string; readonly contentUrl: string; readonly websiteUrl: string; readonly scopes: readonly string[] }[];
  readonly permissions: readonly string[];
  readonly validDomains: readonly string[];
}

/** The manifest for one hub. `accent` is the color behind the icon. */
export function teamsManifest(publicUrl: string, version: string, accent: string): TeamsManifest {
  const url = new URL(publicUrl);
  // Teams takes a version of three numbers.
  const three = (version.split('-')[0] ?? '').split('.').concat(['0', '0', '0']).slice(0, 3).join('.');
  return {
    $schema: `https://developer.microsoft.com/en-us/json-schemas/teams/v${TEAMS_SCHEMA}/MicrosoftTeams.schema.json`,
    manifestVersion: TEAMS_SCHEMA,
    version: three,
    id: teamsAppId(publicUrl),
    developer: { name: 'Vantage', websiteUrl: url.origin, privacyUrl: url.origin, termsOfUseUrl: url.origin },
    name: { short: 'Sprout', full: 'Sprout, from your Vantage hub' },
    description: {
      short: 'Ask Sprout, with the same conversations and tools as in your hub.',
      full: 'Sprout is the agent in your Vantage hub. In Teams it is the same Sprout: your conversations, your tools, signed in as you.',
    },
    icons: TEAMS_ICONS,
    accentColor: accent,
    staticTabs: [{ entityId: 'sprout', name: 'Sprout', contentUrl: `${url.origin}${TEAMS_TAB_PATH}`, websiteUrl: url.origin, scopes: ['personal'] }],
    permissions: ['identity'],
    validDomains: [url.host],
  };
}
