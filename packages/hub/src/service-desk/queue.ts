/**
 * The tickets of a desk person's queue (VAN-5108): every open request of
 * every desk they work, each with the time it has left. What is late and
 * what runs out next comes first, so the next thing to do is the first row.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { workCalendar } from '../time/working.ts';
import { isOwner, ownerKey, ownerLabels } from '../tracking/owner.ts';
import { onTheirAsker } from '../tracking/request-queue.ts';
import { nearest, requestTargets } from '../tracking/targets.ts';
import type { Owner } from '../tracking/state.ts';
import { itemHref } from '../web/item-href.ts';
import { desksOf, works, type MyDesk } from './roster.ts';
import { byOwed, type DeskRow, type Owed } from './rows.ts';

/** The most tickets one queue reads. */
const MOST = 500;

interface Ticket {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly workspace_id: string;
  readonly owner_kind: Owner['kind'] | null;
  readonly owner_id: string | null;
  readonly asker_id: string | null;
  readonly priority: string | null;
  readonly created_at: Date;
}

const ownerOfRow = (t: Ticket): Owner | null => (t.owner_kind && t.owner_id ? { kind: t.owner_kind, id: t.owner_id } : null);

/** A priority worth saying: the top of its kind's list. */
const pressing = (v: string | null): string | undefined => (v && /^(highest|high|urgent|critical)$/i.test(v) ? v.charAt(0).toUpperCase() + v.slice(1).toLowerCase() : undefined);

export interface DeskQueue {
  readonly rows: readonly DeskRow[];
  /** The hours of one working day here, so a length of time reads in days. */
  readonly dayHours: number;
}

/** The desks the caller works, by name. */
export const worked = async (ctx: AppContext, p: Principal): Promise<readonly MyDesk[]> => (await desksOf(ctx.dbRead, p)).filter(works);

/** Every open ticket of these desks, the one owed most first. */
export async function ticketsOf(ctx: AppContext, p: Principal, desks: readonly MyDesk[], now = Date.now()): Promise<DeskQueue> {
  const db = ctx.dbRead;
  const [calendar, tickets] = await Promise.all([
    workCalendar(db, p.orgId),
    desks.length
      ? db.query<Ticket>(
          `select i.id, i.key, i.title, i.workspace_id, i.owner_kind, i.owner_id, i.asker_id, i.labels ->> 'priority' as priority, i.created_at
             from items i join item_kinds k on k.id = i.kind_id
            where i.org_id = $1 and i.workspace_id = any($2::text[]) and k.root = 'request' and i.class not in ('done', 'parked')
            order by i.created_at limit ${MOST}`,
          [p.orgId, desks.map((d) => d.id)],
        )
      : Promise.resolve([]),
  ]);
  const ids = tickets.map((t) => t.id);
  const [targets, waiting, labels] = await Promise.all([requestTargets(db, p.orgId, ids, now), onTheirAsker(db, ids), ownerLabels(db, tickets.flatMap((t) => [ownerOfRow(t), t.asker_id ? { kind: 'user' as const, id: t.asker_id } : null]))]);
  const byId = new Map(desks.map((d) => [d.id, d]));
  const rows = tickets.map((t): DeskRow => {
    const owner = ownerOfRow(t);
    const n = nearest(targets.get(t.id));
    const waits = waiting.has(t.id);
    const owed: Owed | undefined = n?.due !== undefined ? { what: n.what, at: new Date(n.due).toISOString(), ...(n.left <= 0 ? { late: -n.left } : {}) } : undefined;
    const desk = byId.get(t.workspace_id)!;
    const who = t.asker_id ? labels.get(`user:${t.asker_id}`) : undefined;
    const label = owner ? labels.get(ownerKey(owner)) : undefined;
    const priority = pressing(t.priority);
    return {
      id: t.id,
      kind: 'ticket',
      title: t.title,
      key: t.key,
      href: itemHref(desk.slug, t.key),
      since: new Date(t.created_at).toISOString(),
      ...(who ? { who } : {}),
      ...(priority ? { priority } : {}),
      ...(!waits && n?.what === 'answer' ? { says: 'Nobody has answered yet.' } : {}),
      ...(desks.length > 1 ? { desk: desk.name } : {}),
      ...(owner ? { owner: label ?? 'someone' } : {}),
      ...(isOwner(owner, p) ? { mine: true as const } : {}),
      ...(waits ? { waits: true as const } : {}),
      ...(owed ? { owed } : {}),
    };
  });
  return { rows: rows.sort(byOwed), dayHours: calendar.dayHours };
}
