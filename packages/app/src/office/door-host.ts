/**
 * The app a door sits in (VAN-5030 point 4): Word, PowerPoint, Outlook, or
 * Teams.
 * Each opens a sign-in window of its own on the hub and hands back the
 * person's session; the pane does the rest the same way in every one.
 */
import type { DoorDeed } from '../../../hub/src/badges/did.ts';
import type { GoPoints } from '../../../hub/src/go/acts.ts';
import type { OfficeReads } from '../../../hub/src/web/app-paths.ts';
import type { PaneSignIn } from '../../../hub/src/web/office-routes.ts';
import { TEAMS_SIGN_IN_PATH } from '../../../office/src/teams.ts';
import { openInBrowser, type OfficeApi } from './office-host.ts';
import type { Starters } from '../chat/thread/starters.tsx';
import { followMail } from './mail.ts';
import { outlookStarters } from './starters.ts';
import { readHandBack, signInWithDialog } from './sign-in.ts';
import type { TeamsApi } from './teams-host.ts';

export interface DoorHost {
  /** The first of the person's badges that asking here earns. */
  readonly deed?: DoorDeed | undefined;
  /** What the pane says before the person signs in. */
  readonly invite: string;
  /** Opens the app's own sign-in window on the hub, and waits for the person's session. */
  signIn(origin: string): Promise<PaneSignIn>;
  /** Opens an address in the person's own browser, so the pane keeps its place. */
  openOutside(href: string): void;
  /** What the person has open in the app beside the pane, which a message points at: in Outlook, the email being read, or the one selected in the list. The same value until it changes. */
  readonly open?: (() => GoPoints | undefined) | undefined;
  /** Runs each time what is open changes, while the pane stays open. */
  readonly onOpen?: ((f: () => void) => () => void) | undefined;
  /** What a new chat beside this app offers to start from, by what the person's Sprout reads. */
  readonly starters?: ((reads: OfficeReads) => Starters) | undefined;
}

const DEEDS: Readonly<Record<string, DoorDeed>> = { Outlook: 'in-outlook', Word: 'in-word', Excel: 'in-excel', PowerPoint: 'in-powerpoint' };

/** `host` is the Office app that holds the pane, as Office names it. */
export function officeDoor(office: OfficeApi, host: string | null): DoorHost {
  const base = { deed: host ? DEEDS[host] : undefined, signIn: (origin: string) => signInWithDialog(office, origin), openOutside: (href: string) => openInBrowser(office, href) };
  if (host !== 'Outlook') return { ...base, invite: 'Sign in to your hub to ask Sprout about this file.' };
  const follow = followMail(office);
  const open = (): GoPoints | undefined => {
    const p = follow.now();
    return p?.kind === 'one' ? p.mail : undefined;
  };
  return { ...base, invite: 'Sign in to your hub to ask Sprout about your mail.', open, onOpen: follow.onChange, starters: (reads) => outlookStarters(open(), reads) };
}

export function teamsDoor(teams: TeamsApi): DoorHost {
  return {
    deed: 'in-teams',
    invite: 'Sign in to your hub to ask Sprout.',
    signIn: async (origin) => readHandBack(await teams.authentication.authenticate({ url: `${origin}${TEAMS_SIGN_IN_PATH}`, width: 480, height: 640 })),
    openOutside: (href) => void window.open(href, '_blank', 'noopener'),
  };
}
