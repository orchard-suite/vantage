/**
 * The seams of a registry's spine (VAN-3072). A registry's spine is the
 * document `spine` in its workspace: its pages name the building blocks
 * and seams, each citing the records that decided it. A seam is a bullet
 * that starts with a bold name, or a row of a table; the records it cites
 * sit on it. At a record write, the hub hands the writer the records on
 * the seams it touches and refuses the write until it names those it
 * changes or says it changes none. The hub reads no meaning here: it
 * groups records by where the spine cites them, and agents judge.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { documentBySlug, headVersion } from '../documents/repo.ts';
import { CITATION_TOKEN, pageBytes } from '../decisions/citations.ts';
import { refOf, type PlacedRow } from '../decisions/repo.ts';
import { resolveRecords } from '../identity/records.ts';

/** The document in a registry's workspace that holds its spine. */
export const SPINE = 'spine';

export interface Seam {
  /** Its place on the spine, from 1, across its pages in order. */
  readonly n: number;
  readonly name: string;
  readonly page: string;
  /** The records it cites, by id, in the order the spine names them. */
  readonly ids: readonly string[];
}

/** A seam as the page writes it: its name and its text, before its citations are read. */
interface Block {
  readonly name: string;
  readonly text: string;
}

const plain = (s: string): string =>
  s
    .replace(/\[\[[^\]]*\]\]/g, '')
    .replace(/[*`_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.:]$/, '');

/** The seams of one page: each bullet that starts with a bold name, with the lines indented under it, and each table row under a table's header. */
export function seamBlocks(markdown: string): Block[] {
  const out: Block[] = [];
  const lines = markdown.split(/\r?\n/);
  let bullet: { name: string; text: string[] } | undefined;
  const close = (): void => {
    if (bullet) out.push({ name: bullet.name, text: bullet.text.join('\n') });
    bullet = undefined;
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const head = /^[-*]\s+\*\*(.+?)\*\*/.exec(line);
    if (head) {
      close();
      bullet = { name: plain(head[1]!), text: [line] };
      continue;
    }
    if (bullet && /^\s+\S/.test(line)) {
      bullet.text.push(line);
      continue;
    }
    close();
    const row = /^\|(.+)\|\s*$/.exec(line);
    if (!row || /^\|[\s:|-]+\|\s*$/.test(line)) continue;
    // A table's header row is the one its separator follows.
    if (/^\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) continue;
    out.push({ name: plain(row[1]!.split('|')[0]!), text: line });
  }
  close();
  return out;
}

/** The seams of the spine in the workspace, with the records each cites; none when the workspace keeps no spine. */
export async function spineSeams(ctx: Pick<AppContext, 'blob' | 'log'>, db: Db, orgId: string, workspaceId: string): Promise<Seam[]> {
  const doc = await documentBySlug(db, workspaceId, SPINE);
  const head = doc ? await headVersion(db, doc) : undefined;
  if (!head) return [];
  const pages = await pageBytes(ctx, orgId, head.attachments);
  const blocks = Object.keys(pages)
    .sort()
    .flatMap((page) => seamBlocks(new TextDecoder().decode(pages[page])).map((b) => ({ ...b, page })));
  const tokens = blocks.map((b) => [...b.text.matchAll(CITATION_TOKEN)].map((m) => m[1]!));
  const found = await resolveRecords(db, orgId, tokens.flat());
  const seams: Seam[] = [];
  blocks.forEach((b, i) => {
    const ids = [...new Set(tokens[i]!.flatMap((t) => (found.has(t) ? [found.get(t)!.row.id] : [])))];
    if (ids.length) seams.push({ n: seams.length + 1, name: b.name, page: b.page, ids });
  });
  return seams;
}

/** The words of each seam of the workspace's spine that cites a record: what a quote of a line the record decided may come from. */
export async function seamTexts(ctx: Pick<AppContext, 'blob' | 'log'>, db: Db, orgId: string, workspaceId: string, decisionId: string): Promise<string[]> {
  const doc = await documentBySlug(db, workspaceId, SPINE);
  const head = doc ? await headVersion(db, doc) : undefined;
  if (!head) return [];
  const pages = await pageBytes(ctx, orgId, head.attachments);
  const blocks = Object.values(pages).flatMap((bytes) => seamBlocks(new TextDecoder().decode(bytes)));
  const found = await resolveRecords(db, orgId, blocks.flatMap((b) => [...b.text.matchAll(CITATION_TOKEN)].map((m) => m[1]!)));
  return blocks.filter((b) => [...b.text.matchAll(CITATION_TOKEN)].some((m) => found.get(m[1]!)?.row.id === decisionId)).map((b) => b.text);
}

/**
 * Keeps the spine's seams as rows (VAN-3111), read again whenever the
 * spine's head changes: an approved item that rests on a record goes stale
 * when a record newly accepted sits on one of that record's seams, and the
 * stale fact finds that with a join.
 */
export async function indexSeams(ctx: Pick<AppContext, 'blob' | 'log'>, db: Db, orgId: string, workspaceId: string): Promise<number> {
  const seams = await spineSeams(ctx, db, orgId, workspaceId);
  await db.query('delete from spine_seams where workspace_id = $1', [workspaceId]);
  const rows = seams.flatMap((s) => s.ids.map((id) => ({ n: s.n, name: s.name, decision_id: id })));
  if (rows.length) await db.query('insert into spine_seams (org_id, workspace_id, n, name, decision_id) select $1, $2, r.n, r.name, r.decision_id from jsonb_to_recordset($3::jsonb) as r(n int, name text, decision_id text) on conflict do nothing', [orgId, workspaceId, JSON.stringify(rows)]);
  return rows.length;
}

/** What a record write is checked against: the record, what it names, and its prose. */
export interface SeamWrite {
  /** The record's id; absent for a new one. */
  readonly id?: string;
  /** How the answer names it. */
  readonly ref: string;
  /** What it names as changed or related: amends, supersedes, related. */
  readonly names: readonly string[];
  /** Its prose, whose citations find its seams too. */
  readonly prose: string;
}

/** The seams a write touches, and the accepted records on them it does not name. */
export async function seamNeighbours(ctx: AppContext, db: Db, orgId: string, workspaceId: string, w: SeamWrite): Promise<{ seams: Seam[]; records: PlacedRow[] }> {
  const seams = await spineSeams(ctx, db, orgId, workspaceId);
  if (!seams.length) return { seams: [], records: [] };
  const cited = [...(await resolveRecords(db, orgId, [...w.prose.matchAll(CITATION_TOKEN)].map((m) => m[1]!))).values()].map((r) => r.row.id);
  const anchors = new Set([...(w.id ? [w.id] : []), ...w.names, ...cited]);
  const touched = seams.filter((s) => s.ids.some((id) => anchors.has(id)));
  const answered = new Set([...(w.id ? [w.id] : []), ...w.names]);
  const ids = [...new Set(touched.flatMap((s) => s.ids))].filter((id) => !answered.has(id));
  if (!ids.length) return { seams: touched, records: [] };
  const rows = await db.query<PlacedRow>('select d.*, r.prefix, r.workspace_id from decisions d join decision_registries r on r.id = d.registry_id where d.org_id = $1 and d.id = any($2::text[]) and d.status = $3', [orgId, ids, 'accepted']);
  const order = new Map(ids.map((id, i) => [id, i]));
  return { seams: touched, records: rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!) };
}

/**
 * The write-time check (VAN-3072): a record that touches seams of its
 * spine names each accepted record on them it changes, in related or
 * supersedes, or says `changes: none` for the rest. Refused
 * otherwise, with the records to read.
 */
export async function checkSeams(ctx: AppContext, orgId: string, workspaceId: string, w: SeamWrite, changes: 'none' | undefined): Promise<void> {
  if (changes === 'none') return;
  const { seams, records } = await seamNeighbours(ctx, ctx.db, orgId, workspaceId, w);
  if (!records.length) return;
  const list = records.map((r) => `${refOf(r)} ${r.title}`).join('; ');
  const on = seams.map((s) => `"${s.name}"`).join(', ');
  throw badRequest(
    `${w.ref} touches the seam${seams.length === 1 ? '' : 's'} ${on} of the spine, where these accepted records sit and ${w.ref} names none of them: ${list}. Read each (vantage_read <ref>#decision). Change each one ${w.ref} changes in place with vantage_patch and name it in related (a reversal supersedes it), and add changes: none to its header to say it changes none of the rest. A clash you cannot settle by naming is a conflict: vantage_write to conflicts (guide#conflicts-between-records).`,
    { seams: seams.map((s) => s.name), records: records.map(refOf) },
  );
}
