/**
 * Every open item has a next turn (VAN-3129): whose move it is now, worked
 * out from what the item already holds, never stored. In order: whoever
 * holds or claims it; the person its state waits on for an answer; the items it
 * waits on; the person an open `(person)` line names; for work under way
 * with a line a commit or a check meets, the agents acting for its owner
 * (unless the owner held it back); and otherwise its owner. Shipped work
 * with none of these is an orphan, and says so.
 */
import type { AppContext } from '../context.ts';
import { lineHow, type Criterion } from './criteria.ts';
import { hasFact } from './facts.ts';
import type { KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';

/** What the turn is read from: the item, its kind, and what its card already says of it. */
export interface TurnInput {
  readonly item: ItemState;
  readonly def: Pick<KindDef, 'moves' | 'states'>;
  readonly owner: string | null;
  readonly asker: string | null;
  readonly holders: readonly string[];
  readonly claim?: string | undefined;
  readonly criteria?: readonly Criterion[] | undefined;
}

/** The open items it waits on, by key. */
async function waitingOn(ctx: AppContext, item: ItemState): Promise<string[]> {
  const ids = item.links.filter((l) => l.rel === 'waits-on' && !l.target.includes(':')).map((l) => l.target);
  if (!ids.length) return [];
  const rows = await ctx.dbRead.query<{ key: string }>("select key from items where id = any($1::text[]) and class not in ('done', 'parked') order by key", [ids]);
  return rows.map((r) => r.key);
}

/** Who answers the question its state waits on: the roles that move it on, as people where the card names them. */
function answerer(t: TurnInput): string {
  const roles = new Set(t.def.moves.filter((m) => m.from === t.item.state).flatMap((m) => m.who ?? []));
  const named = [...(roles.has('asker') && t.asker ? [t.asker] : []), ...(roles.has('owner') && t.owner ? [t.owner] : [])];
  return named.length ? [...new Set(named)].join(' or ') : `whoever may move it on from ${t.item.state}`;
}

const lineList = (lines: readonly Criterion[]): string => lines.map((c) => `#${c.n}`).join(', ');

/** The person a `(person)` line names, when it names one. */
const namedIn = (c: Criterion): string | undefined => {
  const how = lineHow(c.text);
  return how.how === 'person' ? how.who : undefined;
};

/** The item's next turn, in one line; none for an item done or parked. */
export async function turnOf(ctx: AppContext, t: TurnInput): Promise<string | undefined> {
  const { item } = t;
  if (item.class === 'done' || item.class === 'parked') return undefined;
  if (t.claim) return `its holder: ${t.claim}`;
  if (t.holders.length) return `its holder: ${t.holders.join(', ')}`;
  if (t.def.states.find((st) => st.id === item.state)?.waits) return `${answerer(t)}, to answer its question`;
  const waits = await waitingOn(ctx, item);
  if (waits.length) return `the items it waits on: ${waits.join(', ')}`;
  const open = (t.criteria ?? []).filter((c) => !c.tick);
  const person = open.filter((c) => lineHow(c.text).how === 'person');
  const work = open.filter((c) => lineHow(c.text).how !== 'person');
  if (person.length) {
    const who = [...new Set(person.map((c) => namedIn(c) ?? t.owner ?? 'its owner'))];
    return `${who.join(', ')}, to tick ${lineList(person)}`;
  }
  const owner = t.owner ?? 'nobody: it has no owner';
  if (item.class === 'in-progress' && work.length) return item.heldBack ? `${owner}: held back from agents, with ${lineList(work)} open` : `the agents acting for ${owner}, to meet ${lineList(work)}`;
  if (item.class === 'in-progress' && (await hasFact(ctx.dbRead, item.id, 'orphan'))) return `nobody: an orphan; a release carries every commit, and no line says what is left (${item.key}#criteria)`;
  return item.class === 'not-started' ? `${owner}, to start it or delegate it` : owner;
}
