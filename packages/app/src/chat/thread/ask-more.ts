/** A send a limit held back: where the person may ask for more, the notice of it carries the button (VAN-5021 point 19). */
import { askMorePath } from '../../../../hub/src/sprout/paths.ts';
import { Refused, send } from '../../lib/api.ts';
import { toastManager } from '../ui/toast.tsx';
import { words } from './chat-api.ts';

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
              send('POST', askMorePath, {}).then(
                () => toastManager.add({ type: 'success', title: 'Asked', description: 'The people who run Sprout have your ask. You hear back here.' }),
                (e: unknown) => toastManager.add({ type: 'error', title: 'The ask was not sent', description: words(e) }),
              );
            },
          },
        }
      : {}),
  });
}
