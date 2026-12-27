/**
 * A proposal with nothing left to accept withdraws itself (VAN-3177), so
 * no Inbox asks a person to approve nothing. Two moments find one:
 *
 * - a write that makes the last of its changes so withdraws it in the
 *   same transaction, and the write's answer says it;
 * - the worker's pass (proposal-spent.ts) withdraws one whose changes are each
 *   already so or can no longer be made, within a minute of the item they
 *   name closing.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { classOf, type KindDef, type KindRow } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { append, HUB, stateById } from './store.ts';
import type { Appended } from './notify-items.ts';
import type { ItemState, LabelValue } from './state.ts';
import { isProposal, parseProposal, type Block, type Change } from './proposal.ts';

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

/** The open proposals whose body names one of these items, or every open one; read from the items and their bodies, never the event log (VAN-3122). A discarded item is still named. */
export async function openProposals(db: Db, itemIds: readonly string[] | undefined): Promise<string[]> {
  const open = `select i.id from items i join item_kinds k on k.id = i.kind_id join item_bodies b on b.id = i.body_id where i.class = 'not-started' and k.root = 'proposal'`;
  if (!itemIds) return (await db.query<{ id: string }>(`${open} order by i.id`)).map((r) => r.id);
  if (!itemIds.length) return [];
  const named = await db.query<{ org_id: string; key: string }>(`select i.org_id, i.key from item_rows i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and coalesce(k.root, '') <> 'proposal'`, [[...itemIds]]);
  const out = new Set<string>();
  for (const org of new Set(named.map((r) => r.org_id))) {
    const keys = named.filter((r) => r.org_id === org).map((r) => `%${r.key}%`);
    for (const r of await db.query<{ id: string }>(`${open} and i.org_id = $1 and b.text ilike any($2::text[]) order by i.id`, [org, keys])) out.add(r.id);
  }
  return [...out];
}

/** An open proposal as it stands, with the state a withdrawal takes it to; none for one closed since, or whose changes do not read. */
export async function standing(db: Db, id: string, lock: boolean): Promise<{ s: ItemState; def: KindDef; to: string; block: Block } | undefined> {
  const s = await stateById(db, id, lock);
  if (!s || s.discarded || s.class !== 'not-started') return undefined;
  const def = (await maybe<KindRow>(db, 'select * from item_kinds where id = $1', [s.kindId]))?.definition;
  if (!def || !isProposal(def)) return undefined;
  const to = def.moves.find((m) => m.from === s.state && m.label === 'withdraw')?.to;
  const text = s.bodyId ? (await maybe<{ text: string }>(db, 'select text from item_bodies where id = $1', [s.bodyId]))?.text : undefined;
  if (!to || !text) return undefined;
  try {
    return { s, def, to, block: parseProposal(text) };
  } catch {
    return undefined;
  }
}

/** The ids of the changes already so on the items they name. */
export async function soNow(db: Db, orgId: string, changes: readonly Change[]): Promise<Set<string>> {
  const byKey = async (key: string): Promise<string | undefined> => (await maybe<{ id: string }>(db, 'select id from items where org_id = $1 and key = $2', [orgId, key.trim().toUpperCase()]))?.id;
  const out = new Set<string>();
  for (const c of changes) {
    const target = 'item' in c ? await byKey(c.item) : undefined;
    const t = target ? await stateById(db, target) : undefined;
    if (t && alreadySo(c, t, c.do === 'link' ? await byKey(c.target) : undefined)) out.add(c.id);
  }
  return out;
}

/** Withdraws a proposal as the hub, with why. */
export async function withdraw(tx: Db, at: { s: ItemState; def: KindDef; to: string }, note: string): Promise<Appended> {
  const { s, def, to } = at;
  const members = await membersOf(tx, s.orgId, def);
  const data = { type: 'moved', from: s.state, to, class: classOf(def, to)!, note } as const;
  const after = await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} withdrawn: ${note}`, named: (x) => namedBy(def, x, members) });
  return { before: s, after, data, actor: HUB };
}

/** Withdraws each open proposal that names one of these items and whose every change is already so, in the write's own transaction; answers a line for each. */
export async function settleProposals(tx: Db, itemIds: readonly string[], told: Appended[]): Promise<string[]> {
  const out: string[] = [];
  for (const id of await openProposals(tx, itemIds)) {
    const at = await standing(tx, id, true);
    if (!at || (await soNow(tx, at.s.orgId, at.block.changes)).size < at.block.changes.length) continue;
    told.push(await withdraw(tx, at, ALREADY_SO));
    out.push(`${at.s.key} withdrawn, ${ALREADY_SO}`);
  }
  return out;
}
