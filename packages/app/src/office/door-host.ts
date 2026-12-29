/**
 * The app a door sits in (VAN-5030 point 4): Word, PowerPoint, Outlook, or
 * Teams.
 * Each opens a sign-in window of its own on the hub and hands back the
 * person's session; the pane does the rest the same way in every one.
 */
import type { GoPoints } from '../../../hub/src/go/acts.ts';
import type { OfficeReads } from '../../../hub/src/web/app-paths.ts';
import type { PaneSignIn } from '../../../hub/src/web/office-routes.ts';
import { TEAMS_SIGN_IN_PATH } from '../../../office/src/teams.ts';
import { openInBrowser, type OfficeApi } from './office-host.ts';
import type { Starters } from '../chat/thread/starters.tsx';
import { openMail } from './mail.ts';
import { outlookStarters } from './starters.ts';
import { readHandBack, signInWithDialog } from './sign-in.ts';
import type { TeamsApi } from './teams-host.ts';

export interface DoorHost {
  /** What the pane says before the person signs in. */
  readonly invite: string;
  /** Opens the app's own sign-in window on the hub, and waits for the person's session. */
  signIn(origin: string): Promise<PaneSignIn>;
  /** Opens an address in the person's own browser, so the pane keeps its place. */
  openOutside(href: string): void;
  /** What the person has open in the app beside the pane, which a message points at: in Outlook, the email being read. */
  readonly open?: (() => GoPoints | undefined) | undefined;
  /** What a new chat beside this app offers to start from, by what the person's Sprout reads. */
  readonly starters?: ((reads: OfficeReads) => Starters) | undefined;
}

/** `host` is the Office app that holds the pane, as Office names it. */
export function officeDoor(office: OfficeApi, host: string | null): DoorHost {
  const about = host === 'Outlook' ? 'this mail' : 'this file';
  return { invite: `Sign in to your hub to ask Sprout about ${about}.`, signIn: (origin) => signInWithDialog(office, origin), openOutside: (href) => openInBrowser(office, href), ...(host === 'Outlook' ? { open: () => openMail(office.context.mailbox), starters: (reads: OfficeReads) => outlookStarters(openMail(office.context.mailbox), reads) } : {}) };
}

export function teamsDoor(teams: TeamsApi): DoorHost {
  return {
    invite: 'Sign in to your hub to ask Sprout.',
    signIn: async (origin) => readHandBack(await teams.authentication.authenticate({ url: `${origin}${TEAMS_SIGN_IN_PATH}`, width: 480, height: 640 })),
    openOutside: (href) => void window.open(href, '_blank', 'noopener'),
  };
}
