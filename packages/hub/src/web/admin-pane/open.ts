/**
 * Who the Control room opens to, and as what (VAN-2034, VAN-5048 point 8):
 * every system role sees the whole of it, and whoever looks after a team,
 * with no system role, sees that team alone. The page, its text, and its
 * sheets all come through here, so no door shows more than another.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { forbidden } from '../../http.ts';
import { can, opensHub, requireRoom } from '../../roles.ts';
import { paneModel } from './model.ts';
import type { PaneModel, Sheet } from './shape.ts';
import { personSheet, toolSheet } from './sheets.ts';
import { leadsTeam, teamOf, teamPersonSheet } from './team.ts';

const OPENS = 'the Control room is for System readers, System admins, and Platform admins, and for whoever looks after a team, as that team';

export async function openPane(ctx: AppContext, p: Principal, month?: string): Promise<PaneModel> {
  if (opensHub(p)) return paneModel(ctx, p, month);
  const team = await teamOf(ctx, p);
  if (!team) throw forbidden(OPENS);
  return paneModel(ctx, p, month, new Date(), team);
}

/** Refuses whoever the Control room does not open to. */
export async function requirePane(ctx: AppContext, p: Principal): Promise<void> {
  if (!opensHub(p) && !(await leadsTeam(ctx, p))) throw forbidden(OPENS);
}

export async function openPerson(ctx: AppContext, p: Principal, id: string): Promise<Sheet> {
  if (can(p, 'people', 'read')) return personSheet(ctx, p, id);
  const team = await teamOf(ctx, p);
  return team ? teamPersonSheet(ctx, p, team, id) : personSheet(ctx, requireRoom(p, 'people', 'read'), id);
}

export async function openTool(ctx: AppContext, p: Principal, id: string): Promise<Sheet> {
  if (can(p, 'sprout', 'read')) return toolSheet(ctx, p, id);
  // Who holds it in the team is on the page already; its versions, whom Sprout opens it to, and every act are the admins'.
  if (await leadsTeam(ctx, p)) return { acts: [], groups: [] };
  return toolSheet(ctx, requireRoom(p, 'sprout', 'read'), id);
}
