/**
 * A roadmap's shape, told at the write (VAN-3195). Filing never blocks
 * (VAN-3186), so a write that leaves one of these lands, and its answer
 * says the fix to the agent that made it, in plain words:
 *
 * - an item made on a roadmap whose other items sit under an initiative,
 *   with none: the initiatives to pick from;
 * - an XL size on an item with no parts: split it;
 * - an item put in the nearest horizon with no size, where the kind is
 *   sized: size it.
 *
 * It reads each item as the write leaves it, so a new item and its parent
 * sent in one act say nothing. An import, a mirror, an app, and a request
 * waiting for triage bring what already stands, and are told nothing.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { awaitsTriage } from './gate.ts';
import { kindById, type KindDef } from './kinds.ts';
import { horizonOf } from './rank.ts';
import type { EventData, ItemState } from './state.ts';

/** The size that must be split into parts. */
export const SPLIT_SIZE = 'XL';
/** The most initiatives the line names. */
const CHOICES = 8;

/** One event of the write, with the item as it stood before and after. */
export interface Shaped {
  readonly before: ItemState | undefined;
  readonly after: ItemState;
  readonly data: EventData;
}

/** What a write did to one item that its shape may refuse. */
interface Touch {
  made: boolean;
  sized: boolean;
  intoNear: boolean;
}

const OPEN = new Set(['not-started', 'in-progress']);

/** What each item's events changed, by item id, with its last state. */
function touches(events: readonly Shaped[]): Map<string, { t: Touch; s: ItemState }> {
  const out = new Map<string, { t: Touch; s: ItemState }>();
  for (const e of events) {
    const x = out.get(e.after.id) ?? { t: { made: false, sized: false, intoNear: false }, s: e.after };
    x.s = e.after;
    const d = e.data;
    if (d.type === 'created') {
      x.t.made = true;
      if (d.labels['size'] !== undefined) x.t.sized = true;
      if (d.labels['horizon'] !== undefined) x.t.intoNear = true;
    }
    if (d.type === 'changed' && d.labels) {
      if ('size' in d.labels) x.t.sized = true;
      if ('horizon' in d.labels) x.t.intoNear = true;
      if ('size' in d.labels && d.labels['size'] === null) x.t.intoNear = true;
    }
    out.set(e.after.id, x);
  }
  return out;
}

/** The initiatives the kind's items sit under now, by key and title, and how many there are. */
async function initiatives(tx: Db, kindId: string): Promise<{ named: string[]; total: number }> {
  const rows = await tx.query<{ key: string; title: string }>(
    "select distinct p.key, p.title from items c join items p on p.id = c.parent_id where c.kind_id = $1 and p.class in ('not-started', 'in-progress') order by p.key",
    [kindId],
  );
  return { named: rows.slice(0, CHOICES).map((r) => `${r.key} (${r.title})`), total: rows.length };
}

/** What to say of an item under no initiative, naming the ones to pick from. */
async function noInitiative(tx: Db, def: KindDef, s: ItemState): Promise<string> {
  const { named, total } = await initiatives(tx, s.kindId);
  const pick = named.length ? `: ${named.join(', ')}${total > named.length ? `, or one of ${total - named.length} more` : ''}` : '';
  return `${s.key} sits under no initiative, where the other ${def.name} items sit under one. Put it under the one it serves with parent${pick}, or leave it flat when none fits (VAN-3186)`;
}

/** What the write left on a roadmap that wants a fix, as words to add to its answer, or empty (VAN-3195). Call inside the write's transaction, once its events are in. */
export async function shapeLines(tx: Db, p: Principal, events: readonly Shaped[], passes: boolean | undefined): Promise<string> {
  if (passes || p.mirror || p.module || p.importing) return '';
  const lines: string[] = [];
  for (const { t, s } of touches(events).values()) {
    if (!OPEN.has(s.class)) continue;
    const kind = await kindById(tx, s.kindId);
    if (!kind) continue;
    const def = kind.definition;
    const horizons = horizonOf(def);
    if (!horizons?.length) continue;
    const parts = async (): Promise<boolean> => (await tx.query<{ x: number }>("select 1 as x from items where parent_id = $1 and class <> 'parked' limit 1", [s.id])).length > 0;
    if (t.made && !s.links.some((l) => l.rel === 'part-of') && !awaitsTriage(def, s.state)) {
      const outcomes = await tx.query<{ x: number }>('select 1 as x from items where kind_id = $1 and parent_id is not null and id <> $2 limit 1', [s.kindId, s.id]);
      if (outcomes.length) lines.push(await noInitiative(tx, def, s));
    }
    if (t.sized && s.labels['size'] === SPLIT_SIZE && !(await parts())) lines.push(`${s.key} is ${SPLIT_SIZE}, more than one sitting, and has no parts: file its parts under it (parent: ${s.key}), each one sitting or less`);
    const sized = def.labels.find((l) => l.name === 'size');
    if (t.intoNear && sized && s.labels['horizon'] === horizons[0] && s.labels['size'] === undefined) {
      const choices = sized.type === 'choice' && sized.choices?.length ? ` (${sized.choices.join(', ')})` : '';
      lines.push(`${s.key} is in ${horizons[0]} with no size, and ${def.name} items are sized: set its size${choices} so the forecast counts it`);
    }
  }
  return lines.length ? `. Fix now: ${lines.join('; ')}.` : '';
}
