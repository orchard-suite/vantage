/**
 * What a save of a kind touches before it saves (VAN-3179 point 6): the
 * items it would move out of states it takes away, the items it would
 * strand, and the setup it would break, as every reader answers. The
 * flow editor shows it as a person edits; the save refuses a change that
 * strands an item or breaks setup, and names each.
 */
import type { Db } from '../db/db.ts';
import type { KindDef, KindRow } from '../tracking/kinds.ts';
import { SETUP_READERS } from './registry.ts';
import { type Broken, type KindSave, type SetupSpace } from './readers.ts';

/** The items a key list names before it counts the rest. */
const NAMED_MAX = 5;

export interface ItemsAt {
  readonly state: string;
  /** The state's name, as the kind called it before the save. */
  readonly text: string;
  readonly items: number;
  readonly keys: readonly string[];
}

export interface KindImpact {
  /** Items in a state the save takes away, each group with the state its restate map moves it to. */
  readonly moves: readonly (ItemsAt & { readonly to: string; readonly toText: string })[];
  /** Items in a state the save takes away that nothing moves out: the save is refused while there are any. */
  readonly stranded: readonly ItemsAt[];
  /** Setup that names what the save takes away: the save is refused while there is any. */
  readonly breaks: readonly Broken[];
}

/** What every reader says the save would break. */
export async function setupBreaks(db: Db, save: KindSave): Promise<Broken[]> {
  const out: Broken[] = [];
  for (const r of SETUP_READERS) if (r.breaks) out.push(...(await r.breaks(db, save)));
  return out;
}

/** The space a kind is in, as a reader needs it. */
export async function spaceOf(db: Db, kind: Pick<KindRow, 'workspace_id'>): Promise<SetupSpace> {
  const rows = await db.query<SetupSpace>('select id, slug, settings from workspaces where id = $1', [kind.workspace_id]);
  if (!rows[0]) throw new Error(`no workspace ${kind.workspace_id}`);
  return rows[0];
}

/** Everything a kind's new definition touches: items moved and stranded, and setup broken. `restate` is the map it moves by, its own or its base's. */
export async function kindImpact(db: Db, kind: Pick<KindRow, 'id' | 'org_id' | 'address' | 'workspace_id' | 'definition'>, after: KindDef, restate: Readonly<Record<string, string>> = after.restate ?? {}): Promise<KindImpact> {
  const rows = await db.query<{ state: string; n: number; keys: string[] }>('select state, count(*)::int as n, (array_agg(key order by number))[1:$2] as keys from items where kind_id = $1 group by state order by state', [kind.id, NAMED_MAX]);
  const gone = rows.filter((r) => !after.states.some((s) => s.id === r.state));
  const text = (id: string): string => kind.definition.states.find((s) => s.id === id)?.text ?? after.states.find((s) => s.id === id)?.text ?? id;
  const at = (r: (typeof rows)[number]): ItemsAt => ({ state: r.state, text: text(r.state), items: Number(r.n), keys: r.keys });
  const breaks = await setupBreaks(db, { kind, space: await spaceOf(db, kind), before: kind.definition, after });
  return {
    moves: gone.filter((r) => restate[r.state] !== undefined).map((r) => ({ ...at(r), to: restate[r.state]!, toText: text(restate[r.state]!) })),
    stranded: gone.filter((r) => restate[r.state] === undefined).map(at),
    breaks,
  };
}

/** One piece of broken setup as a refusal names it. */
export function brokenLine(b: Broken): string {
  return `${b.what} "${b.name}" (${b.href}): ${b.why}`;
}

/** The refusal of a save that breaks setup: each piece, and what to do. */
export function breaksRefusal(address: string, breaks: readonly Broken[]): string {
  return `nothing was saved: this change to kind ${address} breaks ${breaks.length} piece${breaks.length === 1 ? '' : 's'} of setup that ${breaks.length === 1 ? 'names' : 'name'} what it takes away. ${breaks.map(brokenLine).join('; ')}. Change ${breaks.length === 1 ? 'it' : 'them'} first, or keep what ${breaks.length === 1 ? 'it names' : 'they name'}`;
}
