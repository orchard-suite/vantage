/** Test help for work the load ledger tells apart: a request, and work that is none. */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { within } from './work.ts';

/**
 * The hub's own function, each call run as a request of its caller's is:
 * it reads a thing once, and answers from the shared facts its process
 * holds (shared/held.ts). Called bare it is work that is no request, and
 * reads the organization's people, spaces, and grants again at every step.
 */
export function asRequest<A extends readonly unknown[], R>(fn: (ctx: AppContext, p: Principal, ...rest: A) => Promise<R>): (ctx: AppContext, p: Principal, ...rest: A) => Promise<R> {
  return (ctx, p, ...rest) => {
    const work = ctx.load.request();
    work.org = p.orgId;
    return within(work, () => fn(ctx, p, ...rest));
  };
}
