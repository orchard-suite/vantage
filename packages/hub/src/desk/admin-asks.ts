/**
 * The Inbox's Admin lane (VAN-5048 point 5): each thing that needs an admin
 * is an ask in every admin's Inbox, the same as the Control room's Needs an
 * admin, with the same act and what it leads to. One ask stands for every
 * thing of its kind, so they clear as one. Nothing is kept: the asks are
 * read from the hub's facts each time, so one clears itself when its cause
 * is gone. A wait the Inbox already holds as an approval of its own is left
 * out.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { hubFacts } from '../web/hub-map-data.ts';
import { hubMapModel } from '../web/hub-map.ts';
import type { Need, Room } from '../web/hub-map-shape.ts';

/** An ask in the Admin lane: a Need with the act that clears it. */
export type AdminAsk = Need & { readonly act: Room };

/** The asks that wait on an admin; none for anyone else. */
export async function adminAsks(ctx: AppContext, p: Principal): Promise<readonly AdminAsk[] | undefined> {
  if (!p.admin) return undefined;
  const m = hubMapModel(await hubFacts(ctx, p.orgId), true);
  return m.needs.filter((n): n is AdminAsk => !!n.act && !n.gated);
}
