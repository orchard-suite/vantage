/**
 * The start of an initiative (VAN-3181, VAN-3211, VAN-5063): its card's
 * Start starts the whole of it, and a part after the first starts from
 * the top, with every part before it. Each goal gets a go of its own.
 */
import type { StartAsk } from '@vantage/layout';
import { useWrite } from '../lib/write.ts';

/** Starts each goal of a start, in the order they run: one go per goal, the same Start an item's page sends. */
export function useStart(): { readonly open: (ask: StartAsk) => Promise<boolean>; readonly busy: boolean; readonly error: string | null } {
  const w = useWrite();
  // The page reads itself again once the starts land, and its sheet names the started work that carries it.
  const open = async (ask: StartAsk): Promise<boolean> => {
    for (const goal of ask.goals) if (!(await w.run('PUT', '/api/v1/items', { item: goal, start: true }))) return false;
    return true;
  };
  return { open, busy: w.busy, error: w.error };
}
