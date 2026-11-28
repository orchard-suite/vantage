/**
 * A ticket in another tracker as a link target (VAN-3027): an item comes
 * from one, waits on one, relates to or duplicates one, or is proven by
 * one. It is named `ticket:<connector>#<key>`, a connector in the item's
 * own workspace, or `ticket:<workspace>/<connector>#<key>`, and kept by the
 * connector's id, so renaming the connector breaks nothing.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { workspaceAt } from '../text/things.ts';
import type { LinkRel } from './state.ts';

/** The relations a ticket may be the target of: never a parent or a milestone, which are the hub's own. */
export const TICKET_RELS: readonly LinkRel[] = ['came-from', 'waits-on', 'relates', 'duplicates', 'proof'];

export const isTicketTarget = (t: string): boolean => t.startsWith('ticket:');

/** A kept ticket target's connector id and key. */
export function parseTicket(kept: string): { sourceId: string; key: string } | undefined {
  const m = /^ticket:([^:]+):(.+)$/.exec(kept);
  return m ? { sourceId: m[1]!, key: m[2]! } : undefined;
}

export const keptTicket = (sourceId: string, key: string): string => `ticket:${sourceId}:${key}`;

/** The connector a workspace holds by its slug. */
export async function connectorBySlug(db: Db, workspaceId: string, slug: string): Promise<{ id: string; connector: string } | undefined> {
  return maybe<{ id: string; connector: string }>(db, 'select id, connector from sources where workspace_id = $1 and slug = $2', [workspaceId, slug]);
}

/** The kept form of a ticket a caller names, checked against the connector it names. */
export async function ticketTarget(ctx: AppContext, p: Principal, itemWorkspaceId: string, rel: LinkRel, target: string): Promise<string> {
  if (!TICKET_RELS.includes(rel)) throw badRequest(`a ${rel} link names an item of the hub; a ticket in another tracker is a target of ${TICKET_RELS.join(', ')}`);
  const m = /^ticket:([^/#]+)\/([^/#]+)#(.+)$/.exec(target) ?? /^ticket:()([^/#]+)#(.+)$/.exec(target);
  if (!m) throw badRequest('a ticket is ticket:<connector>#<key>, a connector in the item\'s workspace (ticket:jira#OPS-12), or ticket:<workspace>/<connector>#<key>');
  const workspaceId = m[1] ? (await workspaceAt(ctx, p, m[1], 'viewer')).id : itemWorkspaceId;
  const source = await connectorBySlug(ctx.db, workspaceId, m[2]!);
  if (!source) throw badRequest(`${m[1] || 'the item\'s workspace'} has no connector ${m[2]}; vantage_sources lists them`);
  return keptTicket(source.id, m[3]!.trim());
}
