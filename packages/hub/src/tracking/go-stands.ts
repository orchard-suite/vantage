/**
 * Where each open item with a go stands: who moves it next, or, for a
 * item that waits on items, who moves each item that holds it. It follows
 * an item's waits down to the items whose next turn is not a wait on other
 * items, and reads each one's mover from the one fold (ORC-4026), never a
 * rule of its own, so its wake and every card say the same mover.
 */
import type { AppContext } from '../context.ts';
import { itemLink, titledLink, workspaceSlug } from '../text/links.ts';
import { people } from './item-turn.ts';
import { waitsLeft } from './go.ts';
import { DESK_QUEUE, HUB_QUEUE } from './mover.ts';
import { moversOf, type ItemMover } from './movers.ts';

/** How far down a chain of waits the walk goes; past it, the item it reached stands for the rest. */
const DEPTH = 6;

/** Who moves one item that holds an item, in the words its wake says. */
export interface Stand {
  /** It is the item itself, not an item it waits on. */
  readonly self: boolean;
  /** The item as a link with its title. */
  readonly link: string;
  /** The same item, for a page that draws the link itself. */
  readonly key: string;
  readonly title: string;
  readonly url: string;
  /** Its next mover is the person who started it. */
  readonly mine: boolean;
  /** An agent run, a machine, or the agents acting for the person who started it work it. */
  readonly working: boolean;
  /** The hub moves it on its own, once its proof arrives: no worker has anything to do on it. */
  readonly hub: boolean;
  /** What follows the item's name when it is the item itself (`waits on you`), and what follows an item it waits on (`which is yours to move`). */
  readonly said: { readonly self: string; readonly item: string };
}

/** The items an item waits on and its person has not started it past, by id. */
const waitIds = (m: ItemMover): string[] => waitsLeft(m.item).filter((l) => !l.target.includes(':')).map((l) => l.target);

/** Each open item's stands, by item id: the item itself when nothing holds it, else each item at the end of its waits. */
export async function standsOf(ctx: AppContext, orgId: string, person: string | null, goals: readonly string[]): Promise<Map<string, Stand[]>> {
  const read = new Map<string, ItemMover>();
  const load = async (ids: readonly string[]): Promise<void> => {
    const want = [...new Set(ids)].filter((id) => !read.has(id));
    for (const m of await moversOf(ctx, orgId, want, false)) read.set(m.item.id, m);
  };
  await load(goals);
  // Each item walks its waits a level at a time; every level reads all items' next items at once.
  const ends = new Map<string, ItemMover[]>();
  let level = goals.flatMap((g) => (read.has(g) ? [{ goal: g, id: g, seen: new Set([g]) }] : []));
  for (let depth = 0; level.length; depth++) {
    await load(level.flatMap((n) => (read.get(n.id)!.turn.whose === 'waits' ? waitIds(read.get(n.id)!) : [])));
    const next: typeof level = [];
    for (const n of level) {
      const m = read.get(n.id)!;
      const under = m.turn.whose === 'waits' && depth < DEPTH ? waitIds(m).filter((id) => read.has(id) && !n.seen.has(id)) : [];
      if (!under.length) ends.set(n.goal, [...(ends.get(n.goal) ?? []), m]);
      for (const id of under) next.push({ goal: n.goal, id, seen: new Set([...n.seen, id]) });
    }
    level = next;
  }
  const all = [...ends.values()].flat();
  const names = await people(ctx, all.flatMap((m) => [m.mover.kind === 'person' ? m.mover.who : null, m.mover.kind === 'queue' && m.mover.who.startsWith('agents:') ? m.mover.who.slice('agents:'.length) : null]));
  const slugs = new Map<string, string>();
  for (const m of all) if (!slugs.has(m.item.workspaceId)) slugs.set(m.item.workspaceId, await workspaceSlug(ctx, m.item.workspaceId));
  const out = new Map<string, Stand[]>();
  for (const [goal, items] of ends) {
    const seen = new Set<string>();
    const stands: Stand[] = [];
    for (const m of items) {
      if (seen.has(m.item.id)) continue;
      seen.add(m.item.id);
      const url = itemLink(ctx, slugs.get(m.item.workspaceId) ?? '', m.item.key);
      stands.push({ self: m.item.id === goal, link: titledLink(m.item.key, m.item.title, url), key: m.item.key, title: m.item.title, url, ...whoOf(m, person, names) });
    }
    out.set(goal, stands);
  }
  return out;
}

type Said = Pick<Stand, 'mine' | 'working' | 'hub' | 'said'>;

const words = (mine: boolean, working: boolean, self: string, item: string, hub = false): Said => ({ mine, working, hub, said: { self, item } });

/** Who moves an item, said to the person who started it. */
function whoOf(m: ItemMover, person: string | null, names: ReadonlyMap<string, string>): Said {
  const v = m.mover;
  const name = (id: string): string => names.get(id) ?? id;
  if (v.kind === 'person') return v.who === person ? words(true, false, 'waits on you', 'which is yours to move') : words(false, false, `waits on ${name(v.who)}`, `which ${name(v.who)} moves next`);
  if (v.kind === 'run') return words(false, true, 'is under way', 'which a run works now');
  if (v.kind === 'machine') return words(false, true, 'is under way', `which ${v.who === person ? 'your machine' : `the machine of ${name(v.who)}`} works now`);
  if (v.kind === 'nobody') return words(false, false, `waits on nobody: ${v.fault === 'orphan' ? 'its work shipped and nothing says what is left' : 'it has no owner'}`, `which nobody moves: ${v.fault === 'orphan' ? 'its work shipped and nothing says what is left' : 'it has no owner'}`);
  if (v.who === HUB_QUEUE) return words(false, false, `waits on ${m.turn.text}`, `which waits on ${m.turn.text}`, true);
  if (v.who === DESK_QUEUE) return words(false, false, 'waits on its service desk', 'which its service desk takes next');
  if (v.who.startsWith('agents:')) {
    const id = v.who.slice('agents:'.length);
    return id === person ? words(false, true, 'is under way', 'which your agents work next') : words(false, false, `waits on the agents acting for ${name(id)}`, `which the agents acting for ${name(id)} move next`);
  }
  return words(false, false, 'waits on its team', 'which its team moves next');
}
