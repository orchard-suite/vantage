/**
 * The app a door sits in (VAN-5030 point 4): Word, PowerPoint, Outlook, or
 * Teams.
 * Each opens a sign-in window of its own on the hub and hands back the
 * person's session; the pane does the rest the same way in every one.
 */
import type { GoPoints } from '../../../hub/src/go/acts.ts';
import type { PaneSignIn } from '../../../hub/src/web/office-routes.ts';
import { TEAMS_SIGN_IN_PATH } from '../../../office/src/teams.ts';
import type { OfficeApi } from './office-host.ts';
import { openMail } from './mail.ts';
import { readHandBack, signInWithDialog } from './sign-in.ts';
import type { TeamsApi } from './teams-host.ts';

export interface DoorHost {
  /** What the pane says before the person signs in. */
  readonly invite: string;
  /** Opens the app's own sign-in window on the hub, and waits for the person's session. */
  signIn(origin: string): Promise<PaneSignIn>;
  /** What the person has open in the app beside the pane, which a message points at: in Outlook, the email being read. */
  readonly open?: (() => GoPoints | undefined) | undefined;
}

/** `host` is the Office app that holds the pane, as Office names it. */
export function officeDoor(office: OfficeApi, host: string | null): DoorHost {
  const about = host === 'Outlook' ? 'this mail' : 'this file';
  return { invite: `Sign in to your hub to ask Sprout about ${about}.`, signIn: (origin) => signInWithDialog(office, origin), ...(host === 'Outlook' ? { open: () => openMail(office.context.mailbox) } : {}) };
}

export function teamsDoor(teams: TeamsApi): DoorHost {
  return {
    invite: 'Sign in to your hub to ask Sprout.',
    signIn: async (origin) => readHandBack(await teams.authentication.authenticate({ url: `${origin}${TEAMS_SIGN_IN_PATH}`, width: 480, height: 640 })),
  };
}
