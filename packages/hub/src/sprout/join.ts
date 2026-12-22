/**
 * Joining a run (ORC-0077 point 12): a person opens a conversation that
 * works an item and steers it as it runs. Only the person it runs for, and
 * an admin of the item's space (its owner, or a Platform admin), may. An
 * admin reads it and sends into it; everything else stays its person's. A
 * space job's run is its space's, so only the space's admins join it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { RUN_STARTED } from './about.ts';
import type { ConversationRow } from './store.ts';

/** A conversation the caller may join: their own, or a run of an item, on a host, in a space they are an admin of. `admin` says it is not their own. */
export async function joinedConversation(ctx: AppContext, p: Principal, id: string): Promise<{ readonly row: ConversationRow; readonly admin: boolean }> {
  const row = await maybe<ConversationRow>(ctx.db, 'select * from sprout_conversations where id = $1 and org_id = $2', [id, p.orgId]);
  // A space job's conversation is its space's (ORC-0077 point 1): its owners read it, and its installer only as one of them.
  if (row?.space_id) {
    const space = !p.agent && !p.viewAs ? await maybe<{ owner_user_id: string | null }>(ctx.db, 'select owner_user_id from workspaces where id = $1', [row.space_id]) : undefined;
    if (space && isWorkspaceOwner(p, space)) return { row, admin: row.user_id !== p.userId };
    throw new HttpError(404, 'no such conversation');
  }
  if (row && row.user_id === p.userId) return { row, admin: false };
  if (row && row.host !== null && !p.agent && !p.viewAs) {
    const space = await maybe<{ owner_user_id: string | null }>(
      ctx.db,
      `select w.owner_user_id from sprout_events a
         join item_rows i on i.org_id = $2 and i.key = substring(a.body->'about'->>'href' from '/work/([^/]+)$')
         join workspaces w on w.id = i.workspace_id
        where a.conversation_id = $1 and a.body->>'kind' = 'about'
          and exists (select 1 from sprout_queue q where q.conversation_id = $1 and q.scheduled and q.text = $3)
        limit 1`,
      [id, p.orgId, RUN_STARTED],
    );
    if (space && isWorkspaceOwner(p, space)) return { row, admin: true };
  }
  throw new HttpError(404, 'no such conversation');
}

/** What an admin sends into another person's run carries who wrote it, for the agent and for its person. */
export const fromAdmin = (who: string, text: string): string => `[${who}, an admin of this space, writes:] ${text}`;
