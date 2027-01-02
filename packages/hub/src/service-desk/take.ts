/**
 * Taking a ticket (VAN-5108): the person's name goes on it in the same step
 * that opens it. Two people who press at once never get the same one: the
 * second is handed the next ticket nobody has.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { forbidden } from '../http.ts';
import { findItemById, requireAuthor } from '../tracking/access.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { ownership } from '../tracking/ownership.ts';
import { isOwner } from '../tracking/owner.ts';
import { commit } from '../tracking/write.ts';
import { itemHref } from '../web/item-href.ts';
import { keepPick, pickOf } from './picks.ts';
import { ticketsOf, worked } from './queue.ts';
import { inCut } from './rows.ts';

/** Takes the ticket named, and with none named or one somebody took a moment ago, the one owed most that nobody has; answers the page to open, or none when nothing is left. */
export async function takeNext(ctx: AppContext, p: Principal, named?: string): Promise<{ readonly href: string | null }> {
  const desks = await worked(ctx, p);
  if (!desks.length) throw forbidden('only the people who work a service desk take its tickets; its owner says who they are');
  const { rows: all, freed, tickets } = await ticketsOf(ctx, p, desks);
  const deskOf = new Map([...tickets].map(([id, t]) => [id, t.workspaceId]));
  const given = all.find((r) => r.id === named && r.held);
  if (given) throw forbidden(`the manager of this desk gives its tickets out, so ask them for ${given.key}`);
  const rows = all.filter((r) => inCut(r, 'mine'));
  const first = named === undefined ? undefined : rows.find((r) => r.id === named);
  for (const r of [...(first ? [first] : []), ...rows.filter((x) => x !== first)]) {
    const f = await findItemById(ctx, p, r.id);
    const href = itemHref(desks.find((d) => d.id === f.item.workspaceId)!.slug, f.item.key);
    // A tracker sets its own tickets' owners, so one of its is opened as it stands.
    if (f.locked) return { href };
    requireAuthor(f);
    let got = false;
    const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
    await commit({ ctx, p, key: undefined }, r.id, async (tx, before) => {
      const s = before!;
      got = !s.owner || isOwner(s.owner, p) || s.owner.id === freed.get(r.id);
      const me = { kind: 'user' as const, id: p.userId };
      // The order is the one its own desk's queue stands in, whatever other desks the reader works.
      const pick = got && !isOwner(s.owner, p) ? pickOf(all.filter((x) => f.item.workspaceId === deskOf.get(x.id)), r.id, f.item.workspaceId, p.userId) : undefined;
      if (pick) await keepPick(tx, p.orgId, pick);
      return { events: got ? ownership(s, me, undefined, undefined).events : [], line: got ? `${s.key} is yours` : `unchanged: someone has ${s.key}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
    });
    if (got) return { href };
  }
  return { href: null };
}
