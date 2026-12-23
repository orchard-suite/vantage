/** Files an order the hub writes for a person (VAN-5049), in the first space of theirs that keeps orders. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { put } from './write.ts';

/** A new order the hub writes for a person: in the space it is about when that space keeps orders, else in the person's own. Answers its key. */
export async function fileOrder(ctx: AppContext, p: Principal, workspaceId: string, order: { readonly title: string; readonly scope: string | null; readonly body?: string; readonly labels?: Readonly<Record<string, string>>; /** Its items, in the order they run, linked as it is made. */ readonly waits?: readonly string[]; /** Its items are what a run said it took, kept as the run named them. */ readonly whole?: boolean }, key: string): Promise<string> {
  const spaces = await ctx.db.query<{ slug: string }>(
    `select slug from workspaces where disabled_at is null and ((id = $1 and kind in ('personal', 'team')) or (org_id = $2 and kind = 'personal' and owner_user_id = $3)) order by (id = $1) desc`,
    [workspaceId, p.orgId, p.userId],
  );
  let last: unknown;
  for (const s of spaces) {
    try {
      const made = await put(ctx, p, { kind: `${s.slug}/orders`, title: order.title, byHub: true, ...(order.scope ? { scope: order.scope } : {}), ...(order.body ? { body: order.body } : {}), labels: { ...order.labels }, ...(order.waits?.length ? { waits: order.waits, ...(order.whole ? { whole: true } : {}) } : {}) }, key);
      return made.key;
    } catch (err) {
      last = err;
    }
  }
  throw last ?? badRequest('you keep no space an order can be filed in');
}
