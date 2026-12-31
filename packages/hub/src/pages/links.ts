/**
 * What a document's pages embed and name, in the link index (VAN-3047,
 * VAN-3045): an embed by the id of the thing it shows, so a rename never
 * breaks it, and each item and record a page's words name. A row keeps when the page
 * first said it. An embed a save adds must name a thing its writer can
 * open; one that was there before stays, whatever became of its thing.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { workspaceRole } from '../authz.ts';
import { badRequest, HttpError } from '../http.ts';
import { resolveRecords } from '../identity/records.ts';
import { itemsByKey } from '../tracking/keys.ts';
import { standardRead } from '../standards/text.ts';
import { runQuery } from '../tracking/query-read.ts';
import { keptIdOf, targetOf, type EmbedTarget } from '../embeds/target.ts';
import type { DocumentForm } from '../documents/form.ts';
import { isKept, type PageFacts } from './kept.ts';

interface Row {
  readonly rel: 'embed' | 'names';
  readonly place_id: string;
  readonly target_id: string | null;
  readonly target_ref: string;
  readonly since: Date | null;
}

/** Whether the writer may open what an embed names: its space, its standard, or the query as they would run it. */
async function opens(ctx: AppContext, p: Principal, t: EmbedTarget): Promise<boolean> {
  if (t.kind === 'thing') return t.thing.workspace_id !== null && (await workspaceRole(ctx.db, p, t.thing.workspace_id)) !== undefined;
  if (t.kind === 'query') return true;
  try {
    if (t.kind === 'set') await runQuery(ctx, p, t.query, { publicly: true, limit: 1 });
    else await standardRead(ctx, p, t.scope);
    return true;
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) return false;
    throw err;
  }
}

/** The items and the records the keys a page's words hold name, by key; a word shaped like a key that names neither is a word. */
export async function namedThings(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, string>> {
  if (!keys.length) return new Map();
  const out = new Map([...(await resolveRecords(db, orgId, keys))].map(([key, r]) => [key, r.row.id]));
  for (const [key, id] of await itemsByKey(db, orgId, [...keys])) out.set(key, id);
  return out;
}

/** Whether an address names a document the same pass writes into this space. */
async function comesWith(db: Db, workspaceId: string, address: string, together: ReadonlySet<string>): Promise<boolean> {
  const [space, slug] = address.split('#')[0]!.split('/');
  return slug !== undefined && together.has(slug) && (await maybe(db, 'select 1 as x from workspaces where id = $1 and slug = $2', [workspaceId, space])) !== undefined;
}

/** Writes what a document's pages embed and name, in place of what they did before. `together` holds the documents the same pass writes that are not here yet. */
export async function indexPageLinks(ctx: AppContext, tx: Db, doc: { readonly orgId: string; readonly id: string; readonly workspaceId: string; readonly versionId: string }, page: PageFacts | undefined, writer: Principal | undefined, together: ReadonlySet<string>): Promise<void> {
  const before = await tx.query<Row>("delete from links where source_id = $1 and source_kind = 'document' and rel in ('embed', 'names') returning rel, place_id, target_id, target_ref, since", [doc.id]);
  if (!page || (!page.embeds.length && !page.names.length)) return;
  const was = new Map<string, Row>();
  for (const b of before) {
    const at = `${b.rel} ${b.target_ref}`;
    const held = was.get(at);
    if (!held || b.since! < held.since!) was.set(at, b);
  }
  const rows: Row[] = [];
  const lost: string[] = [];
  const inTx = { ...ctx, db: tx, dbRead: tx };
  const targets = new Map<string, string | null>();
  for (const { view, address } of page.embeds) {
    const old = was.get(`embed ${address}`);
    if (!targets.has(address)) {
      if (old) targets.set(address, old.target_id);
      else {
        const t = await targetOf(tx, doc.orgId, address);
        const coming = !t && (await comesWith(tx, doc.workspaceId, address, together));
        if (!coming && (!t || (writer && !(await opens(inTx, writer, t))))) {
          lost.push(address);
          continue;
        }
        targets.set(address, t ? keptIdOf(t) : null);
      }
    }
    rows.push({ rel: 'embed', place_id: view, target_id: targets.get(address) ?? null, target_ref: address, since: old?.since ?? null });
  }
  if (lost.length) {
    throw badRequest(`nothing was saved: ${lost.map((a) => `embed:${a}`).join(', ')} name${lost.length === 1 ? 's' : ''} nothing you can open. An embed takes an address: a view or a slide (shop/map#system), a page's section (shop/run-book#steps/restart), an item (SW-12), a record (SHOP-2001), a saved query (queries/web-work), a set of items (?kind: SW is: open), or a line of a standard (standard/program:shop#SHOP-2001). See guide#embeds.`);
  }
  const ids = await namedThings(tx, doc.orgId, [...new Set(page.names.map((n) => n.key))]);
  for (const n of page.names) {
    const id = ids.get(n.key);
    if (id !== undefined) rows.push({ rel: 'names', place_id: n.view, target_id: id, target_ref: n.key, since: was.get(`names ${n.key}`)?.since ?? null });
  }
  if (!rows.length) return;
  await tx.query(
    `insert into links (org_id, source_kind, source_id, version_id, place_kind, place_id, rel, target_id, target_ref, written_as, since)
       select distinct $1, 'document', $2, $3, 'view', r.place_id, r.rel, r.target_id, r.target_ref, r.target_ref, coalesce(r.since, now())
         from jsonb_to_recordset($4::jsonb) as r(rel text, place_id text, target_id text, target_ref text, since timestamptz)`,
    [doc.orgId, doc.id, doc.versionId, JSON.stringify(rows)],
  );
}

/** Whether a document held a page before this save: a save of one that never did writes nothing about pages. */
export const heldPage = async (tx: Db, documentId: string): Promise<boolean> =>
  (await maybe<{ held: boolean }>(tx, "select exists (select 1 from page_keep where document_id = $1) or exists (select 1 from page_updates where document_id = $1) or exists (select 1 from links where source_id = $1 and source_kind = 'document' and rel in ('embed', 'names')) as held", [documentId]))!.held;

/** Keeps a document's pages as a save leaves them: what they embed and name, and the evidence they rest on. A document whose last page is gone is kept no more. */
export async function keepPage(ctx: AppContext, tx: Db, doc: Parameters<typeof indexPageLinks>[2] & { readonly form: DocumentForm }, page: PageFacts | undefined, writer: Principal | undefined, together: ReadonlySet<string>): Promise<void> {
  await indexPageLinks(ctx, tx, doc, page, writer, together);
  if (!page || !isKept(doc.form, true)) {
    await tx.query('delete from page_keep where document_id = $1', [doc.id]);
    return;
  }
  // A guide reads its own evidence, feature by feature, and drafts the page itself (guide/coverage.ts): its code is never told of twice.
  const rests = doc.form !== 'guide';
  await tx.query(
    `insert into page_keep (document_id, org_id, repository, ties, read_version_id) values ($1, $2, $3, $4, $5)
       on conflict (document_id) do update set repository = excluded.repository, ties = excluded.ties, read_version_id = excluded.read_version_id`,
    [doc.id, doc.orgId, (rests && page.repository) || null, JSON.stringify(rests ? page.ties : []), doc.versionId],
  );
}
