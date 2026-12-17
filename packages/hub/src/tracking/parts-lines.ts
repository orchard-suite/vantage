/**
 * A `(parts)` line of a Done when is met by the item's parts, never by a
 * commit or a tick: the hub meets it once every part is done, and opens it
 * again when a part opens, as it works out a parent's state from its parts
 * (VAN-3015). It runs wherever the hub reworks an item, which follows every
 * change to one of its parts. A part set aside does not count, as it does
 * not for the parent's state; an item with no part leaves the line open.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { criteriaOf, EVIDENCE_MAX, lineHow } from './criteria.ts';
import { stepPartSql } from './sql-rules.ts';
import { append, HUB } from './store.ts';
import type { ItemState } from './state.ts';
import type { namedBy } from './gate.ts';

/** Meets or opens each `(parts)` line of the item by its parts now; answers the item as it stands after. */
export async function partsLines(tx: Db, orgId: string, s: ItemState, namer: () => Promise<(x: ItemState) => ReturnType<typeof namedBy>>): Promise<ItemState> {
  if (!s.bodyId) return s;
  const body = (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '';
  const lines = criteriaOf(body, s.ticks).filter((c) => lineHow(c.text).how === 'parts');
  if (!lines.length) return s;
  const parts = await tx.query<{ key: string; class: ItemState['class'] }>(`select c.key, c.class from items c where c.parent_id = $1 and c.class <> 'parked' and not ${stepPartSql('$1')} order by c.key`, [s.id]);
  const open = parts.filter((p) => p.class !== 'done').map((p) => p.key);
  const met = parts.length > 0 && !open.length;
  let state = s;
  for (const line of lines) {
    if (met === !!line.tick) continue;
    const data = met
      ? ({ type: 'ticked', text: line.text, evidence: { check: `every part is done: ${parts.map((p) => p.key).join(', ')}`.slice(0, EVIDENCE_MAX) } } as const)
      : ({ type: 'unticked', text: line.text, note: parts.length ? `${open.join(', ')} ${open.length === 1 ? 'is' : 'are'} open again` : 'it has no part' } as const);
    state = await append(tx, { orgId, itemId: s.id, before: state, data, actor: HUB, key: undefined, answer: `${s.key} criterion ${line.n} ${met ? 'met: every part is done' : `open: ${data.type === 'unticked' ? data.note : ''}`}`, named: await namer() });
  }
  return state;
}
