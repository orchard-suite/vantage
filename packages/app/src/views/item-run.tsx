/**
 * Starts a part of an item with the parts it waits for (VAN-5063): each
 * gets a go of its own, in the order they run, the same Start an item's
 * own page sends.
 */
import { useWrite } from '../lib/write.ts';

export function useChain(): { readonly start: (goals: readonly string[]) => Promise<void>; readonly busy: boolean; readonly error: string | null } {
  const w = useWrite();
  // The first that cannot start stops the rest, which wait for it; the page reads itself again as each lands.
  const start = async (goals: readonly string[]): Promise<void> => {
    for (const goal of goals) if (!(await w.run('PUT', '/api/v1/items', { item: goal, start: true }))) return;
  };
  return { start, busy: w.busy, error: w.error };
}
