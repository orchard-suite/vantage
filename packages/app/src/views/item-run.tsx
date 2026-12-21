/**
 * The order that starts an initiative (VAN-3215, VAN-5063): its card's
 * Start opens one order for the whole of it, and a part after the first
 * starts from the top, with every part before it.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';

type Ask = NonNullable<NonNullable<ItemModel['run']>['order']>;

/** Opens an order: a new item of the orders kind that waits on each item, in the order they run, made with its items in one act. */
export function useOrder(): { readonly open: (ask: Ask) => Promise<boolean>; readonly busy: boolean; readonly error: string | null } {
  const w = useWrite();
  // The page reads itself again once the order lands, and its sheet names the order that carries it.
  const open = (ask: Ask): Promise<boolean> => w.run('PUT', '/api/v1/items', { kind: ask.orders, title: ask.title, waits: ask.goals });
  return { open, busy: w.busy, error: w.error };
}
