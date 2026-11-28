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
import { workspaceAt } from '../text/workspace-at.ts';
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

/** Where a ticket stands as its connector last read it: still reported, gone from a read made since the item named it, or not read since. */
export type TicketState = 'open' | 'closed' | 'unread';

/**
 * SQL for whether the ticket an `item_links` row (aliased `l`) names is
 * not known to be closed: the connector still reports it, or has not read
 * since the item named it. A ticket is closed only when a run that
 * finished after the link no longer reports it.
 */
export const TICKET_NOT_CLOSED = `(exists (select 1 from observed_items o where o.source_id = split_part(l.target, ':', 2) and strpos(o.key, ':' || substr(l.target, length(split_part(l.target, ':', 2)) + 9) || '@') > 0)
  or not exists (select 1 from source_runs r where r.source_id = split_part(l.target, ':', 2) and r.status = 'ok' and r.finished_at > coalesce((select max(e.at) from item_events e where e.item_id = l.item_id and e.type = 'linked' and e.data ->> 'rel' = l.rel and e.data ->> 'target' = l.target), now())))`;

/** One ticket link's state, by the same rule as `TICKET_NOT_CLOSED`, with the time it last changed. */
export async function ticketState(db: Db, itemId: string, rel: LinkRel, kept: string): Promise<{ state: TicketState; status?: string; at: string }> {
  const t = parseTicket(kept);
  if (!t) return { state: 'unread', at: new Date(0).toISOString() };
  const open = await maybe<{ data: { status?: string }; observed: string }>(db, "select data, observed from observed_items where source_id = $1 and strpos(key, ':' || $2 || '@') > 0 limit 1", [t.sourceId, t.key]);
  if (open) return { state: 'open', ...(open.data.status ? { status: open.data.status } : {}), at: open.observed };
  const linked = await maybe<{ at: Date | null }>(db, "select max(at) as at from item_events where item_id = $1 and type = 'linked' and data ->> 'rel' = $2 and data ->> 'target' = $3", [itemId, rel, kept]);
  const ran = await maybe<{ at: Date | null }>(db, "select min(finished_at) as at from source_runs where source_id = $1 and status = 'ok' and finished_at > $2", [t.sourceId, linked?.at ?? new Date()]);
  return ran?.at ? { state: 'closed', at: new Date(ran.at).toISOString() } : { state: 'unread', at: new Date(linked?.at ?? 0).toISOString() };
}

/** The tickets of a connector that items wait on or are proven by: what a tracker connector reads. */
export async function namedTickets(db: Db, sourceId: string): Promise<string[]> {
  const prefix = keptTicket(sourceId, '');
  const rows = await db.query<{ key: string }>("select distinct substr(target, $2) as key from item_links where rel in ('waits-on', 'proof') and target like $1 order by 1", [`${prefix}%`, prefix.length + 1]);
  return rows.map((r) => r.key);
}
