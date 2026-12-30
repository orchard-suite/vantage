/**
 * How the work a chat started stands (ORC-0069 point 8, VAN-5087): each
 * item its person started from a card in it, while the item is open, and
 * one that finished since they last looked. A person has one list, their
 * chats, so a chat's line says when its work needs them, runs, or is done.
 * It is a view of what their Inbox holds: who moves an item comes from the
 * one fold the Inbox reads (tracking/movers.ts), so an answer in either
 * place takes it off both. What the item's run stopped to ask in its own
 * conversation counts too, since its card here takes the answer. An item
 * its person snoozed asks them nothing until it is back. Worked out with
 * the list each time and kept nowhere.
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { snoozedFor } from '../desk/snooze.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { movesReader } from '../tracking/mover.ts';
import { moversOf, type ItemMover } from '../tracking/movers.ts';
import { asks } from '../tracking/questions.ts';
import { itemHref } from '../web/item-href.ts';
import type { ChatWork } from './mark-shape.ts';
import { onItems, type OnItem } from './on-item.ts';
import { runsWait } from './run-waits.ts';
import type { ConversationRow } from './store.ts';

/** An item a chat started, as a stand is worked out from it. */
export interface StandRow {
  readonly id: string;
  readonly key: string;
  readonly over: boolean;
  readonly state_since: Date;
}

interface StartedRow extends StandRow {
  readonly chat: string;
  readonly title: string;
  readonly slug: string;
}

/** Where an item a chat started stands for its person, and since when. */
export type Stand = Pick<ChatWork, 'stand' | 'at'>;

const started = (visible: string): string => `select o.conversation_id as chat, i.id, i.key, i.title, w.slug, i.class = 'done' as over, i.state_since
  from sprout_offers o join sprout_conversations c on c.id = o.conversation_id join item_rows i on i.id = o.item_id and i.discarded is null join workspaces w on w.id = i.workspace_id
  where o.conversation_id = any($1::text[]) and c.settled_at is null
    and (i.class in ('not-started', 'in-progress') or (i.class = 'done' and i.state_since > coalesce(c.visited_at, o.created_at))) and ${visible}`;

/** The most pressing first, as a line says only that. */
const RANK: readonly ChatWork['stand'][] = ['answer', 'approval', 'done', 'working', 'waiting'];

/** What the reader owes the item, when their Inbox holds it as an ask; work they could only start asks them nothing. */
function owed(m: ItemMover, p: Principal): 'answer' | 'approval' | undefined {
  if (!movesReader(m.mover, p) && !m.item.questions.some((q) => q.gate && asks(q, p))) return undefined;
  if (m.item.class === 'not-started' && m.turn.guess === 'rest') return undefined;
  return m.turn.plan || m.turn.person?.as === 'approver' ? 'approval' : 'answer';
}

/** Whether anything works the item now, or is about to: its person's run, or a run or a machine that has it. */
const atWork = (m: ItemMover, run: OnItem | undefined): boolean => run?.state === 'working' || m.mover.kind === 'run' || m.mover.kind === 'machine';

/** How each of these items stands for this reader; nothing for one that is paused, or that nobody has. */
export async function standsOf(ctx: AppContext, p: Principal, rows: readonly StandRow[]): Promise<(r: StandRow) => Stand | undefined> {
  const open = [...new Set(rows.filter((r) => !r.over).map((r) => r.id))];
  // The list is read on the word of a change, so it reads where the change was written.
  const [moves, waits, on, snoozed] = await Promise.all([
    moversOf({ ...ctx, dbRead: ctx.db }, p.orgId, open),
    runsWait(ctx.db, { orgId: p.orgId, userId: p.userId }, open),
    onItems(ctx.db, p.orgId, open),
    open.length ? snoozedFor(ctx.db, p, []) : new Map<string, unknown>(),
  ]);
  const by = new Map(moves.map((m) => [m.item.id, m]));
  return (r) => {
    if (r.over) return { stand: 'done', at: r.state_since.toISOString() };
    const m = by.get(r.id);
    if (!m) return undefined;
    const at = m.mover.since;
    const needs = snoozed.has(r.key) ? undefined : waits.has(r.id) ? 'answer' : owed(m, p);
    if (needs) return { stand: needs, at };
    if (m.item.go?.paused || m.mover.kind === 'nobody' || movesReader(m.mover, p)) return undefined;
    return { stand: atWork(m, on.get(r.id)?.find((c) => c.userId === p.userId && c.works === 'start')) ? 'working' : 'waiting', at };
  };
}

/** The work each of these chats started, by chat, for this reader: what is open and not paused, and what finished since they looked. */
export async function startedWork(ctx: AppContext, p: Principal, chats: readonly ConversationRow[]): Promise<Map<string, readonly ChatWork[]>> {
  const ids = chats.filter((c) => !c.settled_at).map((c) => c.id);
  if (!ids.length || !p.userId) return new Map();
  const visible = visibleWhere(await reachOf(ctx, p), 2);
  const rows = await ctx.db.query<StartedRow>(started(visible.sql), [ids, ...visible.params]);
  if (!rows.length) return new Map();
  const standOf = await standsOf(ctx, p, rows);
  const out = new Map<string, ChatWork[]>();
  for (const r of rows) {
    const stand = standOf(r);
    if (stand) out.set(r.chat, [...(out.get(r.chat) ?? []), { key: r.key, title: r.title, href: itemHref(r.slug, r.key), ...stand }]);
  }
  for (const list of out.values()) list.sort((a, b) => RANK.indexOf(a.stand) - RANK.indexOf(b.stand) || a.at.localeCompare(b.at));
  return out;
}
