/**
 * The pass that ends the size approval (VAN-3186). A size is bookkeeping:
 * an agent sets it alone, and no person approves one. An open proposal an
 * agent filed whose every change sets a size is applied by the hub, each
 * size as its own event, and the proposal closes with a note that says
 * so. The hub runs it with its migrations; once no such proposal is open
 * it finds nothing, so a second run changes nothing.
 */
import type { Db } from '../db/db.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { classOf, kindById, stateOf } from './kinds.ts';
import { parseProposal, type Change } from './proposal.ts';
import type { ItemState } from './state.ts';
import { append, HUB, stateById } from './store.ts';

/** The label a size is kept in, on every kind that sizes its items. */
export const SIZE = 'size';

type SizeChange = Extract<Change, { do: 'label' }>;

/** The sizes a proposal sets, when setting sizes is all it does. */
export function sizesOnly(body: string): SizeChange[] | undefined {
  try {
    const changes = parseProposal(body).changes;
    return changes.every((c): c is SizeChange => c.do === 'label' && c.label === SIZE && c.to !== null) ? (changes as SizeChange[]) : undefined;
  } catch {
    return undefined;
  }
}

/** Applies one proposal's sizes and closes it. Answers whether it did. */
async function applyIn(tx: Db, orgId: string, proposalId: string): Promise<boolean> {
  const first = await stateById(tx, proposalId, true);
  if (!first || first.discarded || first.class !== 'not-started' || !first.bodyId) return false;
  const kind = await kindById(tx, first.kindId);
  const to = kind?.definition.moves.find((m) => m.from === first.state && stateOf(kind.definition, m.to)?.class === 'done')?.to;
  const body = (await tx.query<{ text: string }>('select text from item_bodies where id = $1', [first.bodyId]))[0]?.text ?? '';
  const sizes = sizesOnly(body);
  if (!kind || !to || !sizes) return false;
  const targets = await tx.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and key = any($2::text[])', [orgId, sizes.map((c) => c.item.trim().toUpperCase())]);
  await lockItems(tx, [proposalId, ...targets.map((t) => t.id)]);
  const set: string[] = [];
  for (const c of sizes) {
    const id = targets.find((t) => t.key === c.item.trim().toUpperCase())?.id;
    const s = id ? await stateById(tx, id, true) : undefined;
    const def = s ? (await kindById(tx, s.kindId))?.definition : undefined;
    // A size its kind does not offer, or one a person set since, is left as it stands.
    if (!s || !def || s.class === 'done' || (s.labels[SIZE] ?? null) !== null || !def.labels.find((l) => l.name === SIZE)?.choices?.includes(String(c.to))) continue;
    const members = await membersOf(tx, orgId, def);
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'changed', labels: { [SIZE]: c.to } }, actor: HUB, key: undefined, answer: `${s.key}: sized ${c.to}, as ${first.key} proposed`, proposal: first.id, named: (x: ItemState) => namedBy(def, x, members) });
    set.push(`${s.key} ${c.to}`);
  }
  const s = (await stateById(tx, proposalId, true))!;
  const members = await membersOf(tx, orgId, kind.definition);
  const note = `A size is an agent's to set, and no person approves one (VAN-3186). ${set.length ? `The hub set ${set.join(', ')}.` : 'Each item was sized or closed since, so nothing changed.'}`;
  await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: classOf(kind.definition, to)!, note, accepted: sizes.map((c) => c.id) }, actor: HUB, key: undefined, answer: `${s.key}: its sizes were set with no approval`, named: (x: ItemState) => namedBy(kind.definition, x, members) });
  return true;
}

/** Applies every open proposal that only sets sizes. Answers how many it closed. */
export async function retireSizeApprovals(db: Db): Promise<number> {
  const rows = await db.query<{ id: string; org_id: string }>(
    `select p.id, p.org_id from items p join item_kinds k on k.id = p.kind_id
      where coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'proposal' and p.class = 'not-started' and p.asker_agent is not null
      order by p.org_id, p.number`,
  );
  let closed = 0;
  for (const r of rows) if (await itemTransaction(db, (tx) => applyIn(tx, r.org_id, r.id))) closed++;
  return closed;
}
