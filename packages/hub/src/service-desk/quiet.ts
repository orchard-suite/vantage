/**
 * Tickets whose customer went quiet (VAN-3223). A desk's Playbook says how
 * often it asks again, whether someone calls, and then whether the ticket
 * closes; the hub closes it at that time, so nobody has to remember. A word
 * from the customer within the days the Playbook names opens it again.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { classOf, kindById, type KindDef } from '../tracking/kinds.ts';
import { noticeWrite, type Appended } from '../tracking/notify-items.ts';
import type { EventData, ItemState } from '../tracking/state.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { waysOf } from './playbook/answers.ts';
import { rosters } from './roster.ts';
import { openTickets } from './tickets.ts';

const DAY_MS = 86_400_000;

/** What whoever asked reads when their ticket closes on their silence. */
const closedWords = (opens: number): string => `We have not heard from you, so this is closed for now. Write back in the next ${opens} days, and it opens again.`;
const BACK = 'They wrote after it was closed, so it is open again.';

/** A move of the hub's own on a ticket read again under its lock; nothing when `event` finds no reason for it now. */
async function moves(ctx: AppContext, orgId: string, id: string, event: (tx: Db, s: ItemState, def: KindDef) => Promise<EventData | undefined>): Promise<boolean> {
  const done = await itemTransaction(ctx.db, async (tx): Promise<Appended | undefined> => {
    const before = await stateById(tx, id, true);
    const def = before && (await kindById(tx, before.kindId))?.definition;
    const data = def ? await event(tx, before, def) : undefined;
    if (!before || !def || data?.type !== 'moved') return undefined;
    const members = await membersOf(tx, orgId, def);
    const after = await append(tx, { orgId, itemId: id, before, data, actor: HUB, key: undefined, answer: `${before.key} moved ${data.from} → ${data.to}`, named: (x) => namedBy(def, x, members) });
    return { before, after, data };
  });
  if (done) await Promise.all(await noticeWrite(ctx, HUB, [done]));
  return !!done;
}

/** Closes each ticket whose last wait ran out. */
async function closeQuiet(ctx: AppContext, orgId: string, desks: readonly string[], now: number): Promise<number> {
  let n = 0;
  const over = async (db: Db, only?: readonly string[]) => (await openTickets(db, orgId, desks, now, { only })).filter((t) => t.step.what === 'chase' && t.step.then === 'close');
  for (const t of await over(ctx.db)) {
    const closed = await moves(ctx, orgId, t.id, async (tx, s, def) => {
      const to = def.moves.find((m) => m.from === s.state && classOf(def, m.to) === 'done' && !(m.who ?? []).includes('proof'))?.to;
      if (!to || !(await over(tx, [t.id])).length) return undefined;
      return { type: 'moved', from: s.state, to, class: 'done', note: closedWords(t.way.rules.opens), audience: 'public', grade: 'attested', quiet: true };
    });
    if (closed) n++;
  }
  return n;
}

interface Back {
  readonly id: string;
  readonly workspace_id: string;
  readonly closed: Date;
  readonly word: Date;
}

/** Opens each ticket closed on silence whose customer wrote since, in the days its desk keeps it open to them. */
async function openAgain(ctx: AppContext, orgId: string, desks: readonly string[]): Promise<number> {
  const rows = await ctx.db.query<Back>(
    `select i.id, i.workspace_id, m.at as closed, w.at as word from items i
       cross join lateral (select e.at, e.position, e.data from item_events e where e.item_id = i.id and e.type = 'moved' order by e.position desc limit 1) m
       cross join lateral (select e.at from item_events e where e.item_id = i.id and e.position > m.position and e.type in ('noted', 'answered')
         and (e.data ? 'mailed' or e.data ? 'outside' or e.actor_id = i.asker_id or i.askers ? coalesce(e.actor_id, '')) order by e.position limit 1) w
      where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class = 'done' and i.updated_at > now() - interval '2 days' and m.data ->> 'quiet' = 'true'`,
    [orgId, [...desks]],
  );
  const ways = await waysOf(ctx.db, orgId, rows.map((r) => r.workspace_id));
  let n = 0;
  for (const r of rows) {
    if (+r.word > +r.closed + ways.get(r.workspace_id)!.rules.opens * DAY_MS) continue;
    const opened = await moves(ctx, orgId, r.id, async (_tx, s, def) => {
      const to = s.class === 'done' ? def.moves.find((m) => m.from === s.state && (m.who ?? []).includes('asker'))?.to : undefined;
      const cls = to && classOf(def, to);
      return to && cls && cls !== 'done' && cls !== 'parked' ? { type: 'moved', from: s.state, to, class: cls, note: BACK } : undefined;
    });
    if (opened) n++;
  }
  return n;
}

/** One look at every desk of an organization; answers how many tickets it closed and opened. A desk whose space a tracker fills is left to the tracker. */
export async function deskQuiet(ctx: AppContext, orgId: string, now = Date.now()): Promise<number> {
  const all = [...new Set((await rosters(ctx.db, orgId)).map((r) => r.workspace_id))];
  const desks = all.length ? (await ctx.db.query<{ id: string }>('select w.id from workspaces w where w.id = any($1::text[]) and not w.read_only and not exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live)', [all])).map((r) => r.id) : [];
  if (!desks.length) return 0;
  const opened = await openAgain(ctx, orgId, desks);
  return opened + (await closeQuiet(ctx, orgId, desks, now));
}
