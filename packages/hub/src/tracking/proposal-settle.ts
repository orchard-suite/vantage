/**
 * A proposal already true withdraws itself (VAN-3177). When a write lands
 * on an item an open proposal names, and every change the proposal makes
 * is already so, the hub withdraws it with a note that says
 * so, in the same transaction, and it leaves every Desk. A change the hub
 * cannot judge from the item alone (a new item, an order, a reshape) is
 * never already so, so such a proposal waits for its owner.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { classOf, type KindRow } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { append, HUB, stateById } from './store.ts';
import type { Appended } from './notify-items.ts';
import type { ItemState, LabelValue } from './state.ts';
import { isProposal, parseProposal, type Change } from './proposal.ts';

/** The note a withdrawal carries. */
export const ALREADY_SO = 'every change it makes is already so (VAN-3177)';

const same = (a: LabelValue | null | undefined, b: LabelValue | null): boolean => String(a ?? 'none') === String(b ?? 'none');

/** Whether a change is already so on the item it names, as the item stands now; a link to an item is held by that item's id. */
export function alreadySo(c: Change, s: ItemState, linkedId?: string): boolean {
  switch (c.do) {
    case 'label':
      return same(s.labels[c.label], c.to);
    case 'horizon':
      return same(s.labels['horizon'], c.to);
    case 'link': {
      const held = s.links.some((l) => l.rel === c.rel && (l.target === linkedId || l.target.toUpperCase() === c.target.trim().toUpperCase()));
      return c.remove ? !held : held;
    }
    case 'drop':
      return s.class === 'parked';
    case 'report':
      return s.class === 'done';
    default:
      return false;
  }
}

/** Withdraws each open proposal made against these items whose every change is already so; answers a line for each. */
export async function settleProposals(tx: Db, orgId: string, itemIds: readonly string[], told: Appended[]): Promise<string[]> {
  if (!itemIds.length) return [];
  // The open proposals whose body names one of the items, read from the items and their bodies, never the event log (VAN-3122).
  const keys = (await tx.query<{ key: string }>(`select i.key from items i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and coalesce(k.definition ->> 'root', k.definition ->> 'base', '') <> 'proposal'`, [[...itemIds]])).map((r) => `%${r.key}%`);
  if (!keys.length) return [];
  const open = await tx.query<{ id: string }>(
    `select i.id from items i join item_kinds k on k.id = i.kind_id join item_bodies b on b.id = i.body_id
      where i.org_id = $1 and i.class = 'not-started' and coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'proposal' and b.text ilike any($2::text[])`,
    [orgId, keys],
  );
  const out: string[] = [];
  for (const { id } of open) {
    const s = await stateById(tx, id, true);
    const kind = s && (await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [s.kindId]));
    if (!s || !kind || !isProposal(kind.definition)) continue;
    const def = kind.definition;
    const to = def.moves.find((m) => m.from === s.state && m.label === 'withdraw')?.to;
    const text = s.bodyId ? (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text : undefined;
    if (!to || !text) continue;
    let changes: readonly Change[];
    try {
      changes = parseProposal(text).changes;
    } catch {
      continue;
    }
    let so = changes.length > 0;
    const byKey = async (key: string): Promise<string | undefined> => (await maybe<{ id: string }>(tx, 'select id from items where org_id = $1 and key = $2', [orgId, key.trim().toUpperCase()]))?.id;
    for (const c of changes) {
      const target = so && 'item' in c ? await byKey(c.item) : undefined;
      const t = target ? await stateById(tx, target) : undefined;
      so = so && !!t && alreadySo(c, t, c.do === 'link' ? await byKey(c.target) : undefined);
    }
    if (!so) continue;
    const members = await membersOf(tx, orgId, def);
    const data = { type: 'moved', from: s.state, to, class: classOf(def, to)!, note: ALREADY_SO } as const;
    const after = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} withdrawn: ${ALREADY_SO}`, named: (x) => namedBy(def, x, members) });
    told.push({ before: s, after, data, actor: HUB });
    out.push(`${s.key} withdrawn, ${ALREADY_SO}`);
  }
  return out;
}
