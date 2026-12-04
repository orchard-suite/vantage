/**
 * The full search page at /search?q= (VAN-5017), the palette's "see all":
 * everything the reader may open that the words find, by kind (items,
 * records, documents, people, spaces), each kind with its count, narrowed
 * to one space when asked. Documents and records match by name and by
 * their text, with the passage that matched under the title.
 */
import { bundleHref, libraryBundles } from './bundle-page.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { PALETTE_ICON, paletteSearch, type PaletteHit, type PaletteMark } from '../palette/search.ts';
import { searchDocuments } from '../search.ts';
import { searchDecisions, recordUrl } from '../decisions/read.ts';
import { memberWorkspaces } from '../authz.ts';
import { spaceName } from './library.ts';
import { escapeHtml, snippetHtml } from './html.ts';
import { ico, type IconName } from './icons.ts';
import { keyChip, menuButton, segmented } from './grammar.ts';
import { ring, seal } from './marks.ts';
import { STATUSES } from '../decisions/types.ts';
import { spaceTile } from './shell-panel.ts';
import { familyFor, initials } from './people-faces.ts';

/** How many of each kind the page holds. */
export const SEARCH_EACH = 50;

export const SEARCH_KINDS = ['items', 'records', 'docs', 'bundles', 'people', 'spaces'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
const KIND_WORD: Record<SearchKind, string> = { items: 'Items', records: 'Records', docs: 'Docs', bundles: 'Bundles', people: 'People', spaces: 'Spaces' };
const KIND_ICON: Record<SearchKind, IconName> = { items: 'check', records: 'record', docs: 'page', bundles: 'layers', people: 'users', spaces: 'spaces' };
/** What a hit's kind is called on its own row. */
const KIND_ONE: Record<SearchKind, string> = { items: 'Item', records: 'Record', docs: 'Document', bundles: 'Bundle', people: 'Person', spaces: 'Space' };

export interface SearchRow extends PaletteHit {
  readonly kind: SearchKind;
  /** The space it lives in, by slug, for the space filter. */
  readonly space?: string;
  /** The passage that matched, as Postgres marked it. */
  readonly headline?: string;
}

export interface SearchModel {
  readonly q: string;
  readonly rows: readonly SearchRow[];
  /** The spaces the hits sit in, by slug and name. */
  readonly spaces: readonly { readonly slug: string; readonly name: string }[];
  readonly kind?: SearchKind;
  readonly space?: string;
}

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

/** Reads the kind and space filters from the address. */
export function searchFilter(q: Readonly<Record<string, string | undefined>>): { kind?: SearchKind; space?: string } {
  const kind = SEARCH_KINDS.find((k) => k === q['kind']);
  return { ...(kind ? { kind } : {}), ...(q['space'] ? { space: q['space'] } : {}) };
}

function href(m: Pick<SearchModel, 'q' | 'kind' | 'space'>, change: { kind?: SearchKind | null; space?: string | null }): string {
  const p = new URLSearchParams({ q: m.q });
  const kind = change.kind === null ? undefined : (change.kind ?? m.kind);
  const space = change.space === null ? undefined : (change.space ?? m.space);
  if (kind) p.set('kind', kind);
  if (space) p.set('space', space);
  return `/search?${p.toString()}`;
}

function markHtml(m: PaletteMark): string {
  if ('ring' in m) return ring(m.ring);
  if ('seal' in m) return seal(STATUSES.find((x) => x === m.seal) ?? 'proposed');
  if ('space' in m) return spaceTile({ slug: m.space, name: m.letter });
  if ('person' in m) return `<span class="avatar face fam-${familyFor(m.person)}" aria-hidden="true"><span>${escapeHtml(initials(m.person))}</span></span>`;
  return ico(m.icon === 'road' ? 'road' : m.icon, 16);
}

function hitRow(r: SearchRow): string {
  const key = r.key ? `${keyChip(r.key, r.href)} ` : '';
  const said = r.headline?.replace(/<\/?b>/g, '').trim();
  const snip = r.headline && said && !r.title.toLowerCase().includes(said.toLowerCase()) && !said.toLowerCase().startsWith(r.title.toLowerCase()) ? `<p class="sr-snip">${snippetHtml(r.headline)}</p>` : '';
  const where = r.where ? `<span class="sr-where">${r.space ? spaceTile({ slug: r.space, name: r.where }) : ''}${escapeHtml(r.where)}</span>` : '';
  return `<li class="sr"><span class="sr-mk">${markHtml(r.mark)}</span><div class="sr-b"><div class="sr-t">${key}<a href="${escapeHtml(r.href)}">${escapeHtml(r.title)}</a></div>${snip}${where}</div><span class="sr-kind hide-s">${KIND_ONE[r.kind]}</span></li>`;
}

/** The page body: the search box, the kinds with their counts, the space filter, and the hits. */
export function searchBody(m: SearchModel): string {
  const inSpace = m.space ? m.rows.filter((r) => r.space === m.space) : m.rows;
  const shown = m.kind ? inSpace.filter((r) => r.kind === m.kind) : inSpace;
  const count = (k: SearchKind): number => inSpace.filter((r) => r.kind === k).length;
  const box = `<form class="sbox" method="get" action="/search" role="search">${ico('search', 18)}<input type="search" name="q" value="${escapeHtml(m.q)}" placeholder="Search items, records, documents, people, and spaces" aria-label="Search" autocomplete="off" spellcheck="false"${m.q ? '' : ' autofocus'}>${m.kind ? `<input type="hidden" name="kind" value="${m.kind}">` : ''}${m.space ? `<input type="hidden" name="space" value="${escapeHtml(m.space)}">` : ''}${m.q ? `<span class="sbox-n">${inSpace.length === 1 ? '1 result' : `${inSpace.length} results`}</span>` : ''}</form>`;
  if (!m.q) return `<div class="searchpage">${box}<p class="sempty">Type what you are looking for. Searches names, IDs like <span class="key">BCN-12</span>, and text.</p></div>`;
  const kinds = segmented('Kind', [{ label: `All ${inSpace.length}`, href: href(m, { kind: null }), pressed: !m.kind }, ...SEARCH_KINDS.filter((k) => count(k) || m.kind === k).map((k) => ({ label: `${KIND_WORD[k]} ${count(k)}`, icon: KIND_ICON[k], href: href(m, { kind: k }), pressed: m.kind === k }))]);
  const space = m.spaces.length > 1 || m.space ? menuButton({ label: 'Space', ariaLabel: 'Space', align: 'right', items: [{ label: 'Every space', href: href(m, { space: null }), checked: !m.space }, ...m.spaces.map((s) => ({ label: s.name, href: href(m, { space: s.slug }), checked: m.space === s.slug }))] }) : '';
  const list = shown.length
    ? `<ol class="srs">${shown.map(hitRow).join('')}</ol>`
    : `<div class="sempty"><b>Nothing you can open matches “${escapeHtml(m.q)}”${m.kind || m.space ? ' here' : ''}.</b><p>Searches names, IDs, and text.${m.kind || m.space ? ` <a class="link" href="${escapeHtml(href(m, { kind: null, space: null }))}">Search everything</a>` : ''}</p></div>`;
  return `<div class="searchpage">${box}<div class="sfilters">${kinds}<span class="sp"></span>${space}</div><p class="shint">Best matches first.</p>${list}</div>`;
}
