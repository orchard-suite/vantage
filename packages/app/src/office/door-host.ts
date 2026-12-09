/**
 * The app a door sits in (VAN-5030 point 4): Word or PowerPoint, or Teams.
 * Each opens a sign-in window of its own on the hub and hands back the
 * person's session; the pane does the rest the same way in every one.
 */
import type { PaneSignIn } from '../../../hub/src/web/office-routes.ts';
import { TEAMS_SIGN_IN_PATH } from '../../../office/src/teams.ts';
import type { OfficeApi } from './office-host.ts';
import { readHandBack, signInWithDialog } from './sign-in.ts';
import type { TeamsApi } from './teams-host.ts';

export interface DoorHost {
  /** What the pane says before the person signs in. */
  readonly invite: string;
  /** Opens the app's own sign-in window on the hub, and waits for the person's session. */
  signIn(origin: string): Promise<PaneSignIn>;
}

export function officeDoor(office: OfficeApi): DoorHost {
  return { invite: 'Sign in to your hub to ask Sprout about this file.', signIn: (origin) => signInWithDialog(office, origin) };
}

export function teamsDoor(teams: TeamsApi): DoorHost {
  return {
    invite: 'Sign in to your hub to ask Sprout.',
    signIn: async (origin) => readHandBack(await teams.authentication.authenticate({ url: `${origin}${TEAMS_SIGN_IN_PATH}`, width: 480, height: 640 })),
  };
}
