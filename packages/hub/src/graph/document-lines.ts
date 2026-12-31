/**
 * What a document's parts rest on, as lines of the one index (VAN-3221):
 * its ties to code, its support lines, and its claims, put here in the
 * transaction that saves it, once its parts have their ids.
 */
import { evidenceLines } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import type { DocumentGround } from '../render/save-facts.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { fieldsOfLine, holdLines, type NewLine, type Slot } from './lines.ts';
import { findWebQuotes, settle } from './settle.ts';

const SLOTS: readonly Slot[] = ['evidence', 'claim'];

export interface HeldDocument {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  readonly slug: string;
}

/** The thing each place of a document is, by the name its lines give it: a view that shows a page is that page. */
async function partIds(db: Db, documentId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ place: string; id: string }>(
    `with own as (select id, kind, name, path from things where home_id = $1 and deleted_at is null),
          shown as (select v.name, coalesce(pg.id, v.id) as id, v.id as view from own v left join own pg on pg.kind = 'page' and pg.name = v.path where v.kind = 'view')
     select name as place, id from own where kind in ('box', 'claim')
     union all select name, id from shown
     union all select shown.name || '#' || s.name, s.id from shown join things s on s.home_id in (shown.id, shown.view) and s.kind = 'section' and s.deleted_at is null`,
    [documentId],
  );
  return new Map(rows.map((r) => [r.place, r.id]));
}

const toLine = (g: DocumentGround, claim: string): NewLine => {
  const at = { claim, place: g.place, about: g.about, slot: g.place.startsWith('claims.') ? ('claim' as const) : ('evidence' as const) };
  if ('commit' in g.line) return { ...at, kind: 'observation', source_kind: 'code', source: g.line.repository, files: [...g.line.files], v: g.line.commit };
  return { ...at, ...fieldsOfLine(g.line) };
};

/** Puts a document's lines in the index, and answers the claims it did not hold before. A write by someone is refused when a source is not there or does not say a quote. */
export async function holdDocument(ctx: AppContext, tx: Db, d: HeldDocument, grounds: readonly DocumentGround[], writer: Principal | undefined): Promise<string[]> {
  const holder = { kind: 'document' as const, id: d.id, orgId: d.org_id, workspaceId: d.workspace_id };
  if (!grounds.length) {
    await holdLines(tx, holder, SLOTS, []);
    return [];
  }
  const ids = await partIds(tx, d.id);
  const had = new Set((await tx.query<{ claim: string }>("select distinct claim from supports where holder_id = $1 and slot = 'claim'", [d.id])).map((r) => r.claim));
  const space = (await workspaceById(tx, d.workspace_id))?.slug;
  // A place that names nothing is an error of the document's own check; an old version that has one keeps its line on the document.
  const lines = await settle(ctx, tx, { holder, slots: SLOTS, self: space && `${space}/${d.slug}`, writer }, grounds.map((g) => toLine(g, ids.get(g.place) ?? d.id)));
  await holdLines(tx, holder, SLOTS, lines);
  return [...new Set(lines.filter((l) => l.slot === 'claim' && !had.has(l.claim)).map((l) => l.claim))];
}

/** A text that may quote a web page in a line: only such a document is read twice. */
const QUOTES_WEB = /^\s*(?:-\s*)?(?:claims|evidence):[\s\S]*https?:\/\//m;

/** Looks on the web for the quotes a document brings, before its save opens a transaction. */
export async function findDocumentQuotes(ctx: AppContext, d: { readonly orgId: string; readonly documentId?: string | undefined; readonly yaml: string; readonly imports?: ImportMap | undefined }): Promise<void> {
  if (!QUOTES_WEB.test(d.yaml)) return;
  const doc = loadStored(d.yaml, d.imports ?? {}).document;
  await findWebQuotes(ctx, d.orgId, d.documentId, [...evidenceLines(doc?.evidence).map((e) => e.line), ...(doc?.claims ?? []).flatMap((c) => c.rests_on)]);
}
