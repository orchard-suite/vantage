/**
 * The Inbox's Admin lane (VAN-5048 point 5): each thing that needs an admin
 * is an ask in the Inbox of everyone who acts in the room that fixes it
 * (VAN-2034), the same as the Control room's Needs an
 * admin, with the same act and what it leads to. One ask stands for every
 * thing of its kind, so they clear as one. Nothing is kept: the asks are
 * read from the hub's facts each time, so one clears itself when its cause
 * is gone. A wait the Inbox already holds as an approval of its own is left
 * out. It reads only the facts that can make a need.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { hubFacts } from '../web/hub-map-data.ts';
import { hubMapModel } from '../web/hub-map.ts';
import type { Need, Room } from '../web/hub-map-shape.ts';
import { can, holds, opensHub, overrides } from '../roles.ts';

/** An ask in the Admin lane: a Need with the act that clears it. */
export type AdminAsk = Need & { readonly act: Room };

/** The asks that wait on the reader, each in a room they act in; none for someone with no system role. */
export async function adminAsks(ctx: AppContext, p: Principal): Promise<readonly AdminAsk[] | undefined> {
  if (!opensHub(p)) return undefined;
  const m = hubMapModel(await hubFacts(ctx, p.orgId, p.userId, overrides(p), new Date(), 'needs'), true);
  return m.needs.filter((n): n is AdminAsk => !!n.act && !n.gated && can(p, n.act.page, 'act') && (!n.act.role || holds(p.system, n.act.role)));
}
