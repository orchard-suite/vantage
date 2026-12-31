/**
 * A glossary's words where pages use them (VAN-3099, VANW-267). A page
 * needs no markup: a term's name or other name, written exactly as the
 * glossary writes it, is the term, and its first use on a page links to
 * the definition nearest to the reader's page. The other way round, a term
 * lists every page and journal passage that names it: the ones for which
 * it, and no nearer term, is what the word means.
 */
import { termKey } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { openSources, type LinkRow, type OpenSource } from '../identity/open-sources.ts';
import { termsFrom, termsNamed, termTitle, visibleTerms, type Term, type TermWorkspace } from './reach.ts';

/** The term a link in the index means among these, nearest first: marked up, by any way of writing it; in plain words, by its exact letters. */
const meant = (terms: readonly Term[], r: Pick<LinkRow, 'rel' | 'written_as'>): Term | undefined =>
  r.rel === 'term' ? termsNamed(terms, r.written_as)[0] : terms.find((t) => t.name === r.written_as || t.aliases.includes(r.written_as));

const same = (a: Term, b: Pick<Term, 'document_id' | 'view_id' | 'term_id'>): boolean => a.document_id === b.document_id && a.view_id === b.view_id && a.term_id === b.term_id;

/** Where each word a page uses with no markup opens, for its reader: one entry a way of writing it. A term its page marks up is linked already, and a glossary does not link its own words. */
export async function pageWords(ctx: AppContext, p: Principal, page: { readonly documentId: string; readonly view: string; readonly workspace: TermWorkspace }): Promise<Record<string, { url: string; title: string }>> {
  const rows = await ctx.db.query<Pick<LinkRow, 'rel' | 'written_as'>>("select distinct rel, written_as from links where source_id = $1 and place_kind = 'page' and place_id = $2 and rel in ('term', 'word')", [page.documentId, page.view]);
  if (!rows.some((r) => r.rel === 'word')) return {};
  const terms = await visibleTerms(ctx, p, page.workspace);
  const marked = rows.flatMap((r) => (r.rel === 'term' ? (meant(terms, r) ?? []) : []));
  const out: Record<string, { url: string; title: string }> = {};
  for (const r of rows) {
    const t = r.rel === 'word' ? meant(terms, r) : undefined;
    if (!t || marked.some((m) => same(m, t)) || (t.document_id === page.documentId && t.view_id === page.view)) continue;
    out[r.written_as] = { url: t.url, title: termTitle(t) };
  }
  return out;
}

/** The pages and passages that name each of these terms, by the term's place in the list; its own glossary page is not one. */
export async function termsNamedIn(ctx: AppContext, p: Principal, terms: readonly Pick<Term, 'document_id' | 'view_id' | 'term_id' | 'name' | 'aliases'>[]): Promise<OpenSource[][]> {
  const refs = [...new Set(terms.flatMap((t) => [t.name, t.term_id, ...t.aliases].map(termKey)))];
  const out = terms.map((): OpenSource[] => []);
  if (!refs.length) return out;
  const rows = await ctx.db.query<LinkRow>("select source_kind, source_id, place_kind, place_id, rel, written_as from links where org_id = $1 and target_id is null and target_ref = any($2::text[]) and rel in ('term', 'word') order by source_id, place_id limit 20000", [p.orgId, refs]);
  const { sources } = await openSources(ctx, p, rows);
  if (!sources.length) return out;
  const [from, spaces] = await Promise.all([termsFrom(ctx, p), accessibleWorkspaces(ctx.db, p)]);
  const byId = new Map(spaces.map((w) => [w.id, w]));
  const reached = new Map<string, Term[]>();
  for (const s of sources) {
    const near = reached.get(s.workspaceId) ?? from(byId.get(s.workspaceId));
    reached.set(s.workspaceId, near);
    const means = s.rows.map((r) => meant(near, r));
    terms.forEach((t, i) => {
      const own = s.id === t.document_id && s.rows[0]!.place_id === t.view_id;
      if (!own && means.some((m) => m && same(m, t))) out[i]!.push(s);
    });
  }
  return out;
}

/** The terms one page of a document defines. */
export const termsOn = async (ctx: AppContext, documentId: string, view: string): Promise<Pick<Term, 'document_id' | 'view_id' | 'term_id' | 'name' | 'aliases'>[]> =>
  ctx.db.query('select document_id, view_id, term_id, name, aliases from glossary_terms where document_id = $1 and view_id = $2 order by position', [documentId, view]);
