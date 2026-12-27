/**
 * The items of every kind a workspace defines, in its export (VAN-3045):
 * each item with its whole event log, its bodies, and its files. An
 * import keeps each item's id, key, and number, and appends its events as
 * they were through the store (`restore`), so the one fold makes its
 * state there as it made it here.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { seriesOf } from '../tracking/codes.ts';
import { kindNamed, kindSlug, kindsIn, type KindRow } from '../tracking/kinds.ts';
import { keptLog, makeMonths, restore, type KeptEvent } from '../tracking/store.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { HUB_DIR, idTaken, insertRow, rowsOf, toJson, type Json, type JsonRow, type KeptLine, type People } from './rows.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { workspaceById } from '../workspace-by-id.ts';

const DIR = `${HUB_DIR}/items/`;

interface ItemFile {
  readonly id: string;
  readonly key: string;
  readonly number: number;
  /** The item it is part of, which comes in first. */
  readonly parent: string | null;
  readonly events: readonly KeptEvent[];
  readonly bodies: readonly JsonRow[];
  /** Each file's row; its bytes sit beside the item, under files/ by the file's id. */
  readonly files: readonly JsonRow[];
}

interface KindFile {
  /** The kind's name in its space: its slug there. An export made while a kind held a prefix names that. */
  readonly prefix: string;
  readonly nextNumber: number;
}

/** Writes the items of each kind the workspace defines into `files`; answers the rows, so the people they name can be listed. */
export async function exportItems(ctx: AppContext, orgId: string, workspaceId: string, files: Record<string, Uint8Array>): Promise<{ items: number; rows: Json[] }> {
  const enc = new TextEncoder();
  const rows: Json[] = [];
  let count = 0;
  for (const kind of await kindsIn(ctx.db, orgId, [workspaceId])) {
    const name = kindSlug(kind);
    const series = kind.series_id ?? (await maybe<{ series_id: string | null }>(ctx.db, 'select series_id from workspaces where id = $1', [workspaceId]))?.series_id;
    const next = series ? await maybe<{ next_number: number }>(ctx.db, 'select next_number from key_series where id = $1', [series]) : undefined;
    const kindFile: KindFile = { prefix: name, nextNumber: Number(next?.next_number ?? 1) };
    files[`${DIR}${name}/kind.json`] = enc.encode(JSON.stringify(kindFile, null, 2));
    for (const item of await ctx.db.query<{ id: string; key: string; number: number; parent_id: string | null }>('select id, key, number, parent_id from items where kind_id = $1 order by number', [kind.id])) {
      const stored = await rowsOf(ctx.db, 'item_files', 'item_id = $1 order by created_at, id', [item.id]);
      const file: ItemFile = { id: item.id, key: item.key, number: Number(item.number), parent: item.parent_id, events: await keptLog(ctx.db, item.id), bodies: await rowsOf(ctx.db, 'item_bodies', 'item_id = $1 order by created_at, id', [item.id]), files: stored };
      files[`${DIR}${name}/${item.key}.json`] = enc.encode(JSON.stringify(file, null, 2));
      for (const f of stored) {
        const bytes = await ctx.blob.get(String(f['blob_key']));
        if (bytes) files[`${DIR}${name}/${item.key}/files/${String(f['id'])}`] = bytes;
        else ctx.log.warn('export.item.file.missing', { item: item.key, file: f['id'] });
      }
      rows.push(toJson(file));
      count++;
    }
  }
  return { items: count, rows };
}

/** Brings in the items of an export, each into the kind of its prefix in this workspace; answers a line for each. */
export async function importItems(ctx: AppContext, orgId: string, workspaceId: string, entries: Readonly<Record<string, Uint8Array>>, people: People): Promise<KeptLine[]> {
  const dec = new TextDecoder();
  const lines: KeptLine[] = [];
  const home = await workspaceById(ctx.db, workspaceId);
  for (const path of Object.keys(entries).filter((k) => k.startsWith(DIR) && k.endsWith('/kind.json')).sort()) {
    const folder = path.slice(0, -'kind.json'.length);
    const kindFile = JSON.parse(dec.decode(entries[path]!)) as KindFile;
    const items = Object.keys(entries)
      .filter((k) => k.startsWith(folder) && k.endsWith('.json') && k !== path && !k.slice(folder.length).includes('/'))
      .map((k) => JSON.parse(dec.decode(entries[k]!)) as ItemFile);
    const kind = await kindNamed(ctx.db, orgId, kindFile.prefix, home?.slug);
    if (!kind || kind.workspace_id !== workspaceId) {
      const why = kind ? `the kind ${kindFile.prefix} here is another space's` : `no document here defines the kind ${kindFile.prefix}`;
      for (const i of items) lines.push({ kind: 'item', name: i.key, status: 'refused', why });
      continue;
    }
    // The items number in the series their kind files in here; each keeps its own number there.
    const series = await ctx.db.transaction((tx) => seriesOf(tx, kind));
    for (const item of parentsFirst(items)) lines.push({ kind: 'item', name: item.key, ...(await placeItem(ctx, orgId, workspaceId, kind, series, item, entries, folder, people)) });
    await ctx.db.query('update key_series set next_number = greatest(next_number, $2, (select coalesce(max(number), 0) + 1 from item_rows where series_id = $1)) where id = $1', [series, kindFile.nextNumber]);
  }
  return lines;
}

/** Items in an order where each one's parent comes before it. */
function parentsFirst(items: readonly ItemFile[]): ItemFile[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: ItemFile[] = [];
  const placed = new Set<string>();
  const visit = (i: ItemFile, path: ReadonlySet<string>): void => {
    if (placed.has(i.id) || path.has(i.id)) return;
    const parent = i.parent ? byId.get(i.parent) : undefined;
    if (parent) visit(parent, new Set([...path, i.id]));
    placed.add(i.id);
    out.push(i);
  };
  for (const i of [...items].sort((a, b) => a.number - b.number)) visit(i, new Set());
  return out;
}

async function placeItem(ctx: AppContext, orgId: string, workspaceId: string, kind: KindRow, series: string, item: ItemFile, entries: Readonly<Record<string, Uint8Array>>, folder: string, people: People): Promise<Omit<KeptLine, 'kind' | 'name'>> {
  const db = ctx.db;
  const held = (await db.query<{ kind_id: string }>('select kind_id from items where id = $1', [item.id]))[0];
  if (held) return held.kind_id === kind.id ? { status: 'exists' } : { status: 'refused', why: `its id ${item.id} is another item's in this hub` };
  if (await idTaken(db, item.id)) return { status: 'refused', why: `its id ${item.id} is held by another thing in this hub` };
  if ((await db.query('select 1 as x from item_rows where series_id = $1 and number = $2', [series, item.number])).length) return { status: 'refused', why: `another item holds the number ${item.number} here` };
  const clash = await taken(db, item);
  if (clash) return { status: 'refused', why: clash };
  const events = item.events.map((e): KeptEvent => {
    const data = people.map(e.data);
    return { ...e, actorId: e.actorId === null ? null : people.map(e.actorId), data: data.type === 'created' ? { ...data, kindId: kind.id, workspaceId, series } : data.type === 'renumbered' ? { ...data, series } : data.type === 'rekinded' ? { ...data, kindId: kind.id, ...(data.workspaceId ? { workspaceId } : {}) } : data };
  });
  const members = await membersOf(db, orgId, kind.definition);
  // Its history keeps its own times, so the log's months for them are made first (VAN-3122).
  await makeMonths(db, events.map((e) => e.at));
  const stored: string[] = [];
  try {
    await itemTransaction(db, async (tx) => {
      for (const b of item.bodies) await insertRow(tx, 'item_bodies', { ...b, item_id: item.id });
      for (const f of item.files) {
        const bytes = entries[`${folder}${item.key}/files/${String(f['id'])}`];
        if (!bytes) continue;
        const key = `items/${orgId}/${item.id}/${String(f['id'])}`;
        await ctx.blob.put(key, bytes, String(f['content_type']));
        stored.push(key);
        await insertRow(tx, 'item_files', { ...f, item_id: item.id, blob_key: key });
      }
      await restore(tx, orgId, item.id, events, (s) => namedBy(kind.definition, s, members));
    });
  } catch (err) {
    for (const key of stored) await ctx.blob.delete(key).catch(() => undefined);
    ctx.log.warn('import.item.refused', { item: item.key, error: (err as Error).message });
    return { status: 'refused', why: (err as Error).message };
  }
  return { status: 'kept' };
}

/** Why an item cannot come in with its ids, when one of its events, bodies, or files has an id this hub holds. */
async function taken(db: Db, item: ItemFile): Promise<string | undefined> {
  const ids = (rows: readonly JsonRow[]): string[] => rows.map((r) => String(r['id']));
  if ((await db.query('select 1 as x from item_event_ids where id = any($1::text[])', [item.events.map((e) => e.id)])).length) return 'one of its events is already in this hub';
  if ((await db.query('select 1 as x from item_bodies where id = any($1::text[])', [ids(item.bodies)])).length) return 'one of its bodies is already in this hub';
  if ((await db.query('select 1 as x from item_files where id = any($1::text[])', [ids(item.files)])).length) return 'one of its files is already in this hub';
  return undefined;
}
