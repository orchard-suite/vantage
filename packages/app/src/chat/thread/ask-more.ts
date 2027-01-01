/** A person at a limit asks for more (VAN-5021 point 19): from the card of the turn it cut, or from the notice of a send it held back. */
import { askMorePath } from '../../../../hub/src/sprout/paths.ts';
import { Refused, send } from '../../lib/api.ts';
import { toastManager } from '../ui/toast.tsx';
import { words } from './chat-api.ts';

/** Asks the people who run Sprout for more, and says how that went; false where it was not sent. */
export function askForMore(): Promise<boolean> {
  return send('POST', askMorePath, {}).then(
    () => {
      toastManager.add({ type: 'success', title: 'Asked', description: 'The people who run Sprout have your ask. You hear back here.' });
      return true;
    },
    (e: unknown) => {
      toastManager.add({ type: 'error', title: 'The ask was not sent', description: words(e) });
      return false;
    },
  );
}

/** Says a send a limit held back was not sent; where the person may ask for more, the notice carries the button. */
export function tellNotSent(error: unknown): void {
  const mayAsk = error instanceof Refused && error.details?.['mayAsk'] === true;
  const id = toastManager.add({
    type: 'error',
    title: 'The message was not sent',
    description: words(error),
    ...(mayAsk
      ? {
          actionProps: {
            children: 'Ask for more',
            onClick: () => {
              toastManager.close(id);
              void askForMore();
            },
          },
        }
      : {}),
  });
}
