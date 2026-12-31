/**
 * A roadmap's shape, told at the write (VAN-3195). Filing never blocks
 * (VAN-3186), so a write that leaves one of these lands, and its answer
 * says the fix to the agent that made it, in plain words:
 *
 * - a roadmap item made under no epic, once its type has a first epic: the
 *   epics to pick from. Until then the type is a plain list, and nothing
 *   is said;
 * - an epic reported done or dropped while parts of it are still open:
 *   each open part, which no epic's line holds from then;
 * - an item put in a plan with no size, where the kind is
 *   sized: size it;
 * - an item an agent's run made apart from another open item the same run
 *   made, on any kind: the wait to link when one must be done first, so
 *   what comes first is on the hub and not only in a conversation
 *   (VAN-3218). Parts of one parent are apart from nothing: their parent's
 *   lineup holds them.
 *
 * It reads each item as the write leaves it, so a new item and its parent
 * sent in one act say nothing. An import, a mirror, and an app bring
 * what already stands, and are told nothing; a request is told nothing of
 * order, and one waiting for triage nothing at all.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { eventOf, keyed } from '../models/event-keys.ts';
import { awaitsTriage } from './triage-states.ts';
import { kindById, linesUp, rootOf } from './kinds.ts';
import { horizonOf } from './rank.ts';
import type { EventData, ItemState } from './state.ts';

/** The most initiatives the line names. */
const CHOICES = 8;

/** The most items a run made apart that the line names. */
const APART = 3;

/** One event of the write, with the item as it stood before and after. */
export interface Shaped {
  readonly before: ItemState | undefined;
  readonly after: ItemState;
  readonly data: EventData;
}

/** The most open parts the line names. */
const PARTS = 5;

/** What a write did to one item that its shape may refuse. */
interface Touch {
  made: boolean;
  intoPlan: boolean;
  /** It left the open classes by this write: reported done, shipped, or dropped. */
  closed: boolean;
}

const OPEN = new Set(['not-started', 'in-progress']);

/** What each item's events changed, by item id, with its last state. */
function touches(events: readonly Shaped[]): Map<string, { t: Touch; s: ItemState }> {
  const out = new Map<string, { t: Touch; s: ItemState }>();
  for (const e of events) {
    const x = out.get(e.after.id) ?? { t: { made: false, intoPlan: false, closed: false }, s: e.after };
    x.s = e.after;
    const d = e.data;
    if (e.before && OPEN.has(e.before.class) && !OPEN.has(e.after.class)) x.t.closed = true;
    if (d.type === 'created') {
      x.t.made = true;
    }
    if (d.type === 'planned' && d.plan) x.t.intoPlan = true;
    if (d.type === 'changed' && d.labels) {
      if ('size' in d.labels && d.labels['size'] === null) x.t.intoPlan = true;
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

/** Whether an item has parts: one made with its parts in one act is an epic of its own. */
const hasParts = async (tx: Db, id: string): Promise<boolean> => (await tx.query('select 1 as x from items where parent_id = $1 limit 1', [id])).length > 0;

/** What to say of a roadmap item under no epic, naming the ones to pick from; nothing until the type has an epic. */
async function noInitiative(tx: Db, s: ItemState): Promise<string | undefined> {
  const { named, total } = await initiatives(tx, s.kindId);
  if (!named.length) return undefined;
  return `${s.key} sits under no epic. Put it under the one it serves with parent: ${named.join(', ')}${total > named.length ? `, or one of ${total - named.length} more` : ''}; or leave it at the top when it is an epic of its own (VAN-3186)`;
}

/** What to say of an item that left the open classes with parts still open, naming them; nothing when none is open. */
async function openParts(tx: Db, s: ItemState, epic: boolean): Promise<string | undefined> {
  const rows = await tx.query<{ key: string; title: string }>(
    "select key, title from items where parent_id = $1 and class in ('not-started', 'in-progress') order by rank collate \"C\" nulls last, key limit $2",
    [s.id, PARTS + 1],
  );
  if (!rows.length) return undefined;
  const named = rows.slice(0, PARTS).map((r) => `${r.key} (${r.title})`).join(', ');
  return `${s.key} is ${s.class === 'parked' ? 'dropped' : 'done'} with parts still open: ${named}${rows.length > PARTS ? ', and more' : ''}. ${epic ? "No epic's line holds them now: finish or drop each, or move it under the epic that carries it on with parent" : 'Finish or drop each, or move it under the item that carries it on with parent'}`;
}

/** What to say of an item its run made apart from open items the run made before it: under another parent or none, with no link either way. Nothing where there is none. */
async function madeApart(tx: Db, orgId: string, run: string, s: ItemState): Promise<string | undefined> {
  const rows = await tx.query<{ key: string; title: string }>(
    `select i.key, i.title from ${keyed('$1', "'run:' || $2::text")} k ${eventOf('k', 'e')} join items i on i.id = e.item_id
      where e.type = 'created' and i.id <> $3 and i.class in ('not-started', 'in-progress')
        and e.position < (select min(position) from item_events where org_id = $1 and item_id = $3)
        and (i.parent_id is null or i.parent_id is distinct from (select parent_id from items where id = $3))
        and not exists (select 1 from item_links l where (l.item_id = i.id and l.target = $3) or (l.item_id = $3 and l.target = i.id))
      order by e.position desc limit ${APART + 1}`,
    [orgId, run, s.id],
  );
  if (!rows.length) return undefined;
  const named = rows.slice(0, APART).map((r) => `${r.key} (${r.title})`).join(', ');
  return `${s.key} stands apart from ${named}${rows.length > APART ? ', and more' : ''}, which this run also filed, and nothing on the hub says which comes first. If one must be done before another, link the later one to it now with link {rel: waits-on, target, why}, so it is not left in the conversation (VAN-3218)`;
}

/** What the write left on a roadmap that wants a fix, as words to add to its answer, or empty (VAN-3195). Call inside the write's transaction, once its events are in. */
export async function shapeLines(tx: Db, p: Principal, events: readonly Shaped[], passes: boolean | undefined, run?: string): Promise<string> {
  if (passes || p.mirror || p.module || p.importing) return '';
  const lines: string[] = [];
  for (const { t, s } of touches(events).values()) {
    if (!t.closed && !OPEN.has(s.class)) continue;
    const kind = await kindById(tx, s.kindId);
    if (!kind) continue;
    const def = kind.definition;
    if (t.closed) {
      const left = await openParts(tx, s, linesUp(def));
      if (left) lines.push(left);
    }
    if (!OPEN.has(s.class)) continue;
    if (t.made && linesUp(def) && !s.links.some((l) => l.rel === 'part-of') && !awaitsTriage(def, s.state) && !(await hasParts(tx, s.id))) {
      const loose = await noInitiative(tx, s);
      if (loose) lines.push(loose);
    }
    // Whoever asks sets no order: what comes first is said of the work a request becomes.
    const apart = t.made && run && rootOf(def) !== 'request' && !awaitsTriage(def, s.state) ? await madeApart(tx, p.orgId, run, s) : undefined;
    if (apart) lines.push(apart);
    const horizons = horizonOf(def);
    if (!horizons?.length) continue;
    const sized = def.labels.find((l) => l.name === 'size');
    if (t.intoPlan && sized && s.plan && s.labels['size'] === undefined) {
      const choices = sized.type === 'choice' && sized.choices?.length ? ` (${sized.choices.join(', ')})` : '';
      lines.push(`${s.key} is in a plan with no size, and ${def.name} items are sized: set its size${choices} so the forecast counts it`);
    }
  }
  return lines.length ? `. Fix now: ${lines.join('; ')}.` : '';
}
