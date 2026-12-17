/**
 * An item becomes another kind of its space and keeps its key (VAN-3144).
 * A kind is a field of the item, so the change is one event: the item
 * stands in the new kind's lifecycle, in the state of the same name, or
 * else the first of the same class. It stays in its space, under the
 * space's code, so nothing that names it breaks.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { listAddress } from '../text/address.ts';
import { requireAuthor, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { takesPart, type KindRow } from './kinds.ts';
import { commit, type WriteAnswer } from './write.ts';

/** The state an item of one kind stands in when it becomes another: the same state, else the first of its class, else the kind's first. */
export function stateIn(kind: Pick<KindRow, 'address' | 'definition'>, state: string, cls: string): { id: string; class: KindRow['definition']['states'][number]['class'] } {
  const states = kind.definition.states;
  const s = states.find((x) => x.id === state) ?? states.find((x) => x.class === cls) ?? states[0];
  if (!s) throw badRequest(`${kind.address} has no lifecycle to stand in`);
  return { id: s.id, class: s.class };
}

/** Changes an item's kind: an author of its space, to a kind of the same space. */
export async function rekind(ctx: AppContext, p: Principal, f: Found, kind: KindRow, key: string | undefined): Promise<WriteAnswer> {
  requireAuthor(f);
  const from = f.kind;
  if (kind.workspace_id !== f.item.workspaceId) throw badRequest(`${f.item.key} becomes another kind of its own space, so its key stands; ${listAddress(kind.address)} is another space's`);
  if (from.series_id || kind.series_id) throw badRequest(`${f.item.key} keeps its kind: a kind that keeps numbers of its own, like a mirrored tracker's, neither gives nor takes items`);
  if (from.definition.owner || kind.definition.owner) throw badRequest(`${f.item.key} keeps its kind: an app keeps ${from.definition.owner ? 'its' : `${kind.definition.name}'s`} items, so the hub does not move them between kinds`);
  // What it is part of, and what is part of it, must still fit.
  const rows = await ctx.db.query<{ key: string; kind_id: string; definition: KindRow['definition']; child: boolean }>(
    `select i.key, k.id as kind_id, k.definition, false as child from item_rows i join item_kinds k on k.id = i.kind_id where i.id = $2 and i.org_id = $1
     union all
     select i.key, k.id as kind_id, k.definition, true as child from items i join item_kinds k on k.id = i.kind_id where i.parent_id = $3 and i.org_id = $1`,
    [p.orgId, f.item.links.find((l) => l.rel === 'part-of')?.target ?? '', f.item.id],
  );
  const parent = rows.find((r) => !r.child);
  if (parent && !takesPart(parent, kind)) throw badRequest(`${f.item.key} is part of ${parent.key}, whose kind takes no ${kind.definition.name} as a part; take it out of ${parent.key} first`);
  const misfit = rows.filter((r) => r.child && !takesPart(kind, { id: r.kind_id }));
  if (misfit.length) throw badRequest(`${kind.definition.name} takes no part of the kind of ${misfit.slice(0, 5).map((r) => r.key).join(', ')}; move ${misfit.length === 1 ? 'it' : 'them'} out of ${f.item.key} first`);
  const members = await membersOf(ctx.db, p.orgId, kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const to = stateIn(kind, s.state, s.class);
    return {
      events: [{ id: s.id, data: { type: 'rekinded', kindId: kind.id, from: from.id, state: to.id, class: to.class } }],
      line: `${s.key} is now ${kind.definition.name} (${listAddress(kind.address)}), in ${to.id}; its key stands`,
      key: s.key,
      named: (x) => namedBy(kind.definition, x, members),
    };
  });
}
