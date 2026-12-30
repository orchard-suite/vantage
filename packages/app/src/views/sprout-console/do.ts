/**
 * One change a page of the Sprout section makes: the call, the hub's own
 * words for what it did where it has some, and a fresh read of the page, so
 * what shows is what was kept.
 */
import { useContext, useState } from 'react';
import type { Call } from '../../../../hub/src/web/sprout-console/blocks.ts';
import { ReadsOnly } from '../../kit/settings.tsx';
import { useActs } from '../../lib/acts.tsx';
import { send } from '../../lib/api.ts';

/** Whether the reader only reads here. */
export const useReads = (): boolean => useContext(ReadsOnly);

export type Doing = Omit<Call, 'label'>;

export function useDo(): { readonly busy: boolean; readonly run: (c: Doing) => Promise<boolean> } {
  const { say, refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const run = async (c: Doing): Promise<boolean> => {
    if (c.confirm && !window.confirm(c.confirm)) return false;
    setBusy(true);
    try {
      const answer = await send<{ readonly message?: unknown; readonly address?: unknown }>(c.method, c.url, c.body);
      // A save of the settings answers in the words of its text address, which are for an agent.
      const words = typeof answer?.message === 'string' && answer.address === undefined ? answer.message : c.done;
      await refresh();
      if (words) say(words);
      return true;
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
