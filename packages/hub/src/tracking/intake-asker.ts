/**
 * Who asked for a request filed here from another hub (VAN-3213). The
 * intake read that brought it says who asked there, so the item keeps
 * that person as its asker, whoever's agent files the copy. Someone the
 * hub has not met becomes a pending person, as a tracker's people do.
 */
import type { AppContext } from '../context.ts';
import { normalAddress } from '../auth/address.ts';
import { holdersOf, pendingTrackerPerson } from '../auth/people.ts';

/** The person who asked for the request an intake of the space holds under this ref; nothing when none does, or it names no address. */
export async function intakeAsker(ctx: AppContext, orgId: string, workspaceId: string, ref: string): Promise<string | undefined> {
  const rows = await ctx.db.query<{ asker: string | null }>('select h.asker from hub_intake h join sources s on s.id = h.source_id where h.org_id = $1 and s.workspace_id = $2 and h.key = $3', [orgId, workspaceId, ref]);
  const email = normalAddress(rows[0]?.asker);
  if (!email) return undefined;
  const held = (await holdersOf(ctx.db, orgId, [email])).get(email);
  return held?.userId ?? ctx.db.transaction((tx) => pendingTrackerPerson(tx, orgId, { address: email, email }));
}
