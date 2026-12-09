/**
 * How the pane signs the person in (VAN-5030 point 3): a window of the
 * app's own (Office's dialog here, Teams' in door-host.ts) opens the hub's sign-in, and its last page hands back the
 * person's session. The pane keeps it in its own storage, so the next time
 * it opens the person is in; a session the hub no longer takes is dropped.
 */
import type { PaneSignIn } from '../../../hub/src/web/office-routes.ts';
import { SIGN_IN_PATH } from '../../../office/src/manifest.ts';
import type { OfficeApi } from './office-host.ts';

const KEY = 'vantage.pane.session';

/** The session the pane kept, if it holds one. */
export function keptSession(storage: Storage = localStorage): PaneSignIn | undefined {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? 'null') as Partial<PaneSignIn> | null;
    return typeof v?.session === 'string' && typeof v.csrf === 'string' ? { session: v.session, csrf: v.csrf } : undefined;
  } catch {
    return undefined;
  }
}

export function keepSession(s: PaneSignIn | undefined, storage: Storage = localStorage): void {
  if (s) storage.setItem(KEY, JSON.stringify(s));
  else storage.removeItem(KEY);
}

/** What a sign-in window sent back, as the person's session; anything else is a refusal. */
export function readHandBack(message: string | undefined): PaneSignIn {
  try {
    const got = JSON.parse(message ?? '') as Partial<PaneSignIn>;
    if (typeof got.session === 'string' && typeof got.csrf === 'string') return { session: got.session, csrf: got.csrf };
  } catch {
    // Not what the hub's page sends.
  }
  throw new Error('The sign-in sent nothing back.');
}

/** Opens the dialog and waits for the person's session; a dialog closed before then is a refusal. */
export function signInWithDialog(office: OfficeApi, origin: string): Promise<PaneSignIn> {
  return new Promise((resolve, reject) => {
    office.context.ui.displayDialogAsync(`${origin}${SIGN_IN_PATH}`, { height: 60, width: 30, promptBeforeOpen: false }, (opened) => {
      if (opened.status !== 'succeeded') return reject(new Error(opened.error?.message ?? 'The sign-in window did not open.'));
      const dialog = opened.value;
      dialog.addEventHandler(office.EventType.DialogMessageReceived, (arg) => {
        dialog.close();
        try {
          resolve(readHandBack(arg.message));
        } catch (e) {
          reject(e);
        }
      });
      dialog.addEventHandler(office.EventType.DialogEventReceived, () => reject(new Error('The sign-in window closed before you signed in.')));
    });
  });
}
