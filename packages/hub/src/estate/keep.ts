/**
 * Keeps what each document says of the estate (VAN-0004), as its save read
 * it, and who the connectors saw change the files under each box. A
 * history holds a repository's latest commits only, so the authors add up
 * from one read to the next and are never taken away.
 */
import { pathMatches } from '@vantage/model';
import { MapAssetSource } from '@vantage/render';
import { pageBytes } from '../decisions/citations.ts';
import type { Attachment } from '../documents/assets.ts';
import { documentForm } from '../documents/form.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import type { PageContext } from '../pages/kept.ts';
import { readHistory, type History } from '../sources/history.ts';
import { estateFactsOf, type BoxFacts, type EstateFacts } from './facts.ts';

/** How many documents a first read holds in memory at once. */
const FIRST_READS = 40;
/** The most authors kept for one box: past one, how many more changes nothing. */
const AUTHORS_KEPT = 5;

/** Who changed the files under one box: their emails in lower case, and how many commits the last history read showed. */
export interface BoxAuthors {
  readonly emails: readonly string[];
  readonly commits: number;
}

/** An address a machine commits by, whose commits say nothing about who knows the code. */
export const isMachine = (email: string): boolean => /\[bot\]@|^(noreply|no-reply|donotreply)@/i.test(email);

/** The write of what a version says of the estate, by the places of its values: its document, its organization, and `thingsOf` from `from` on. A save sends it inside a statement of its own. */
export function thingsInsert(at: { readonly doc: number; readonly org: number; readonly from: number }, held: 'keep' | 'replace'): string {
  const then = held === 'keep' ? 'nothing' : 'update set repository = excluded.repository, paged = excluded.paged, boxes = excluded.boxes';
  return `insert into document_things (document_id, org_id, repository, paged, boxes) values ($${at.doc}, $${at.org}, $${at.from}, $${at.from + 1}, $${at.from + 2}) on conflict (document_id) do ${then}`;
}

/** The values `thingsInsert` takes: the repository, whether it holds a page, and its boxes. */
export const thingsOf = (facts: EstateFacts | undefined): readonly unknown[] => [facts?.repository ?? null, facts?.paged ?? false, JSON.stringify(facts?.boxes ?? [])];

/** Adds the authors a history shows to those kept for each box. */
export function withAuthors(boxes: readonly BoxFacts[], before: Readonly<Record<string, BoxAuthors>>, history: Pick<History, 'commits'>): Record<string, BoxAuthors> {
  const out: Record<string, BoxAuthors> = {};
  for (const b of boxes) {
    if (!b.files.length) continue;
    const touched = history.commits.filter((c) => c.files.some((f) => b.files.some((x) => pathMatches(x, f.path))));
    const seen = touched.flatMap((c) => (c.author?.email && !isMachine(c.author.email) ? [c.author.email.trim().toLowerCase()] : []));
    const was = before[b.id];
    const emails = [...new Set([...(was?.emails ?? []), ...seen])].slice(0, AUTHORS_KEPT);
    if (emails.length) out[b.id] = { emails, commits: Math.max(was?.commits ?? 0, seen.length) };
  }
  return out;
}

/** Reads who changed the files under each box of the diagrams that rest on a repository, after a connector read it again. */
export async function refreshAuthors(ctx: PageContext, orgId: string, repository: string, documentIds?: readonly string[]): Promise<void> {
  const rows = await ctx.db.query<{ document_id: string; boxes: BoxFacts[]; authors: Record<string, BoxAuthors> }>(
    "select document_id, boxes, authors from document_things where org_id = $1 and repository = $2 and boxes <> '[]'::jsonb and ($3::text[] is null or document_id = any($3::text[]))",
    [orgId, repository, documentIds ?? null],
  );
  const history = rows.length ? await readHistory(ctx, orgId, repository) : undefined;
  if (!history) return;
  const changed = rows.flatMap((r) => {
    const authors = withAuthors(r.boxes, r.authors, history);
    const text = (x: Record<string, BoxAuthors>): string => Object.keys(x).sort().map((k) => `${k} ${x[k]!.commits} ${x[k]!.emails.join(' ')}`).join('\n');
    return text(authors) === text(r.authors) ? [] : [{ id: r.document_id, authors }];
  });
  if (changed.length) await ctx.db.query('update document_things t set authors = x.authors from jsonb_to_recordset($1::jsonb) as x(id text, authors jsonb) where t.document_id = x.id', [JSON.stringify(changed)]);
}

/** Reads every document no save has read since their boxes began to be kept, some at a time. It ends only once none is left: a count of a part of them would call a thing bare whose page it had not read. */
export async function readFirst(ctx: PageContext, orgId: string, atOnce = FIRST_READS): Promise<number> {
  let read = 0;
  for (let n = atOnce; n === atOnce; read += n) n = await readSome(ctx, orgId, atOnce);
  return read;
}

/** Reads the newest of the documents not read yet, and says how many. */
async function readSome(ctx: PageContext, orgId: string, atOnce: number): Promise<number> {
  const docs = await ctx.db.query<{ id: string; yaml: string; imports: ImportMap; attachments: Attachment[] }>(
    `select d.id, v.yaml, v.imports, v.attachments from documents d join versions v on v.id = d.head_version_id
      where d.org_id = $1 and not exists (select 1 from document_things t where t.document_id = d.id) order by d.updated_at desc limit $2`,
    [orgId, atOnce],
  );
  for (const d of docs) {
    let facts: EstateFacts | undefined;
    try {
      const loaded = loadStored(d.yaml, d.imports);
      const assets = new MapAssetSource({ ...(await pageBytes(ctx, orgId, d.attachments)) });
      facts = loaded.model && estateFactsOf(loaded.model, loaded.document, assets, documentForm(loaded.model, loaded.document));
    } catch (err) {
      // A document whose text no longer reads says nothing until its next save.
      ctx.log.warn('estate.first-read.failed', { documentId: d.id, error: (err as Error).message });
    }
    // A save that came since says it better, so its row stays.
    await ctx.db.query(thingsInsert({ doc: 1, org: 2, from: 3 }, 'keep'), [d.id, orgId, ...thingsOf(facts)]);
    if (facts?.repository && facts.boxes.length) await refreshAuthors(ctx, orgId, facts.repository, [d.id]);
  }
  return docs.length;
}
