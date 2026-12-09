/**
 * A workspace's decision registries and every record in them, in its
 * export (VAN-3045). Each record travels twice: as its text form, which a
 * person or an agent reads, and as its row with its revisions and what it
 * governs, which the import reads, because only the row holds what the hub
 * keeps beside the text (who accepted it, a revision that waits, its
 * history). An import keeps each record's id, number, and category.
 */
import { formatNumber } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { listPlaced, registryByPrefix, reindex } from '../decisions/repo.ts';
import { indexRecord } from '../decisions/citations.ts';
import { present, recordUrl } from '../decisions/read.ts';
import { recordText } from '../text/record-text.ts';
import { codeTaken } from '../tracking/codes.ts';
import { HUB_DIR, idTaken, insertRow, rowsOf, type Json, type JsonRow, type KeptLine, type People } from './rows.ts';

const DIR = `${HUB_DIR}/records/`;

/** One record as the import reads it. */
interface RecordFile {
  readonly record: JsonRow;
  readonly revisions: readonly JsonRow[];
  readonly links: readonly JsonRow[];
}

/** Writes every registry of the workspace and its records into `files`; answers the rows, so the people they name can be listed. */
export async function exportRecords(ctx: AppContext, reader: Principal | undefined, workspace: { readonly id: string; readonly slug: string }, files: Record<string, Uint8Array>): Promise<{ records: number; rows: Json[] }> {
  const enc = new TextEncoder();
  const rows: Json[] = [];
  let records = 0;
  for (const registry of await rowsOf(ctx.db, 'decision_registries', 'workspace_id = $1 order by prefix', [workspace.id])) {
    const prefix = String(registry['prefix']);
    const id = String(registry['id']);
    files[`${DIR}${prefix}/registry.json`] = enc.encode(JSON.stringify(registry, null, 2));
    rows.push(registry);
    const texts = new Map<string, string>();
    if (reader) for (const d of await present(ctx, reader, await listPlaced(ctx.db, [id], {}, 10_000))) texts.set(d.id, recordText(d, `${ctx.config.PUBLIC_URL}${recordUrl(workspace.slug, d.ref)}`));
    for (const record of await rowsOf(ctx.db, 'decisions', 'registry_id = $1 order by number', [id])) {
      const recordId = String(record['id']);
      const file: RecordFile = {
        record,
        revisions: await rowsOf(ctx.db, 'decision_revisions', 'decision_id = $1 order by created_at, id', [recordId]),
        links: await rowsOf(ctx.db, 'decision_links', 'decision_id = $1 order by document_id, target_kind, target_id', [recordId]),
      };
      const key = `${prefix}-${formatNumber(Number(record['number']))}`;
      files[`${DIR}${prefix}/${key}.json`] = enc.encode(JSON.stringify(file, null, 2));
      const text = texts.get(recordId);
      if (text) files[`${DIR}${prefix}/${key}.md`] = enc.encode(text);
      rows.push(file.record, ...file.revisions);
      records++;
    }
  }
  return { records, rows };
}

/** Brings in the registries and records of an export; answers a line for each, and the ids of the records it kept. */
export async function importRecords(db: Db, orgId: string, workspaceId: string, entries: Readonly<Record<string, Uint8Array>>, people: People): Promise<{ lines: KeptLine[]; kept: string[] }> {
  const dec = new TextDecoder();
  const lines: KeptLine[] = [];
  const kept: string[] = [];
  const read = <T>(path: string): T => JSON.parse(dec.decode(entries[path]!)) as T;
  const registryFiles = Object.keys(entries).filter((k) => k.startsWith(DIR) && k.endsWith('/registry.json')).sort();
  const supersede: { id: string; supersedes: Json; supersededBy: Json }[] = [];
  for (const path of registryFiles) {
    const folder = path.slice(0, -'registry.json'.length);
    const registry = read<JsonRow>(path);
    const prefix = String(registry['prefix']);
    const recordFiles = Object.keys(entries).filter((k) => k.startsWith(folder) && k.endsWith('.json') && k !== path).sort();
    const target = await placeRegistry(db, orgId, workspaceId, registry, people);
    lines.push(target.line);
    if (!target.id) {
      for (const f of recordFiles) lines.push({ kind: 'record', name: f.slice(folder.length, -'.json'.length), status: 'refused', why: `its registry ${prefix} did not come in` });
      continue;
    }
    for (const f of recordFiles) {
      const file = read<RecordFile>(f);
      const line = await placeRecord(db, orgId, target.id, file, people);
      lines.push({ ...line, name: f.slice(folder.length, -'.json'.length) });
      if (line.status === 'kept') {
        kept.push(String(file.record['id']));
        supersede.push({ id: String(file.record['id']), supersedes: file.record['supersedes_id'] ?? null, supersededBy: file.record['superseded_by_id'] ?? null });
      }
    }
  }
  // A supersede link names another record, which may come in after the one that names it.
  for (const s of supersede) {
    await db.query('update decisions set supersedes_id = (select id from decisions where id = $2), superseded_by_id = (select id from decisions where id = $3) where id = $1', [s.id, s.supersedes, s.supersededBy]);
  }
  return { lines, kept };
}

/** The registry the records go in: the workspace's own by that prefix, or a new one with the exported id when no other thing holds it. */
async function placeRegistry(db: Db, orgId: string, workspaceId: string, registry: JsonRow, people: People): Promise<{ id: string | undefined; line: KeptLine }> {
  const prefix = String(registry['prefix']);
  const existing = await registryByPrefix(db, orgId, prefix);
  if (existing) {
    return existing.workspace_id === workspaceId ? { id: existing.id, line: { kind: 'registry', name: prefix, status: 'exists' } } : { id: undefined, line: { kind: 'registry', name: prefix, status: 'refused', why: `another workspace's registry holds the prefix ${prefix}` } };
  }
  if (await codeTaken(db, orgId, prefix)) return { id: undefined, line: { kind: 'registry', name: prefix, status: 'refused', why: `a space's work holds, or once held, the code ${prefix}` } };
  const exported = String(registry['id']);
  const free = !(await db.query('select 1 as x from decision_registries where id = $1', [exported])).length;
  const id = free ? exported : randomId();
  await insertRow(db, 'decision_registries', people.map({ ...registry, id, org_id: orgId, workspace_id: workspaceId }));
  return { id, line: { kind: 'registry', name: prefix, status: 'kept', ...(free ? {} : { why: 'its id is held in this hub, so it took a new one; its records keep theirs' }) } };
}

async function placeRecord(db: Db, orgId: string, registryId: string, file: RecordFile, people: People): Promise<Omit<KeptLine, 'name'>> {
  const id = String(file.record['id']);
  const number = Number(file.record['number']);
  const held = (await db.query<{ registry_id: string }>('select registry_id from decisions where id = $1', [id]))[0];
  if (held) return held.registry_id === registryId ? { kind: 'record', status: 'exists' } : { kind: 'record', status: 'refused', why: `its id ${id} is another record's in this hub` };
  if (await idTaken(db, id)) return { kind: 'record', status: 'refused', why: `its id ${id} is held by another thing in this hub` };
  if ((await db.query('select 1 as x from decisions where registry_id = $1 and number = $2', [registryId, number])).length) return { kind: 'record', status: 'refused', why: `another record holds number ${number} here` };
  await db.transaction(async (tx) => {
    await insertRow(tx, 'decisions', people.map({ ...file.record, org_id: orgId, registry_id: registryId, supersedes_id: null, superseded_by_id: null, cites_indexed: false }));
    for (const r of file.revisions) {
      if ((await tx.query('select 1 as x from decision_revisions where id = $1', [r['id']])).length) continue;
      await insertRow(tx, 'decision_revisions', people.map({ ...r, org_id: orgId, decision_id: id }));
    }
    for (const l of file.links) {
      if (!(await tx.query('select 1 as x from documents where id = $1 and org_id = $2', [l['document_id'], orgId])).length) continue;
      await insertRow(tx, 'decision_links', { ...l, org_id: orgId, decision_id: id });
    }
  });
  return { kind: 'record', status: 'kept' };
}

/** Puts kept records in the search index, with every number they held, and their citations in the link index: call once their aliases are back. */
export async function reindexRecords(db: Db, orgId: string, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    await reindex(db, id);
    await db.transaction((tx) => indexRecord(tx, orgId, id));
  }
}
