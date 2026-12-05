/**
 * What the search page at /search?q= (VAN-5017), the palette's "see all", finds:
 * everything the reader may open that the words find, by kind (items,
 * records, documents, people, spaces), each kind with its count, narrowed
 * to one space when asked. Documents and records match by name and by
 * their text, with the passage that matched under the title.
 */
import { bundleHref, libraryBundles } from './bundle-page.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { PALETTE_ICON, paletteSearch, type PaletteHit } from '../palette/search.ts';
import { searchDocuments } from '../search.ts';
import { searchDecisions, recordUrl } from '../decisions/read.ts';
import { memberWorkspaces } from '../authz.ts';
import { spaceName } from './library.ts';
import { SEARCH_EACH, type SearchKind, type SearchRow } from './search-model.ts';

/** Everything `q` finds for this reader: the palette's lists at the page's size, with the text matches of documents and records folded in. */
export async function searchRows(ctx: AppContext, p: Principal, q: string): Promise<{ rows: SearchRow[]; spaces: { slug: string; name: string }[] }> {
  const words = q.trim().slice(0, 100);
  if (!words) return { rows: [], spaces: [] };
  const [found, docs, records, workspaces] = await Promise.all([paletteSearch(ctx, p, words, SEARCH_EACH), searchDocuments(ctx.dbRead, p, words, SEARCH_EACH), searchDecisions(ctx, p, words, SEARCH_EACH), memberWorkspaces(ctx.dbRead, p)]);
  const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  const slugOf = (href: string): string | undefined => /^\/w\/([^/?#]+)/.exec(href)?.[1];
  const rows: SearchRow[] = [];
  const seen = new Set<string>();
  const add = (kind: SearchKind, h: PaletteHit, headline?: string): void => {
    if (seen.has(h.href)) return;
    seen.add(h.href);
    const space = slugOf(h.href);
    rows.push({ ...h, kind, ...(space ? { space: decodeURIComponent(space) } : {}), ...(headline ? { headline } : {}) });
  };
  const recordText = new Map(records.map((r) => [recordUrl(r.workspaceSlug, r.ref), r.headline]));
  for (const h of found.items) add('items', h);
  for (const h of found.records) add('records', h, recordText.get(h.href));
  for (const r of records) add('records', { key: r.ref, title: r.title, href: recordUrl(r.workspaceSlug, r.ref), where: names.get(r.workspaceSlug) ?? r.workspaceSlug, mark: { seal: r.status } }, r.headline);
  for (const h of found.docs) add('docs', h);
  // A kind's definition is setup, never a document a search lists (VAN-3068); a text match says where it matched.
  for (const d of docs) if (d.form !== 'kind') add('docs', { title: d.name, href: `/w/${encodeURIComponent(d.workspaceSlug)}/${encodeURIComponent(d.documentSlug)}`, where: names.get(d.workspaceSlug) ?? d.workspaceSlug, mark: { icon: PALETTE_ICON[d.form ?? 'diagram'] } }, prose(d.headline));
  // The Library's bundles whose name or descriptions hold the words (VAN-3049).
  const want = words.toLowerCase();
  for (const b of await libraryBundles(ctx, p)) if (`${b.name} ${b.line}`.toLowerCase().includes(want)) add('bundles', { title: b.name, href: bundleHref(b.slug), where: 'Library', mark: { icon: 'layers' } }, b.line);
  for (const h of found.people) add('people', h);
  for (const h of found.spaces) add('spaces', h);
  const inUse = new Set(rows.map((r) => r.space).filter((s): s is string => s !== undefined));
  const spaces = [...inUse].map((slug) => ({ slug, name: names.get(slug) ?? slug })).sort((a, b) => a.name.localeCompare(b.name));
  return { rows, spaces };
}

/** A document's matched passage as words: the YAML keys and marks around them taken out. */
export function prose(headline: string): string {
  return headline.replace(/(^|\s)[-{}[\],]+(?=\s|$)/g, ' ').replace(/\b[a-z_]+:\s/g, '').replace(/[{}[\]]/g, '').replace(/\s+/g, ' ').trim();
}
