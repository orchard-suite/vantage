/**
 * The Library's model (VAN-5017, VAN-5044): every document the reader may
 * open, the records decided lately, each space that holds one, and what
 * the address asks for. One list replaces All documents, Starred, Shared
 * with you, and each space's Documents tab: what changed today, what was
 * decided lately, then the rest, newest first, with the reader's own
 * pages kept apart so they never bury the shared ones. The kind, space,
 * and show filters narrow it, a space's folders appear when the Library is
 * narrowed to that space, and Starred holds the starred documents beside
 * the starred spaces. Pure, so the page in the browser narrows and groups
 * with the same rules.
 */
import type { DocumentForm } from '../documents/form-words.ts';
import type { BundleCard } from '../bundles/cards.ts';
import { dateRange, parseQuery, type ParsedQuery } from '../tracking/query.ts';
import type { FilterBar } from './work-bulk.ts';
import type { WorkViews } from './work-saved.ts';

/** The forms the Library lists; a kind's definition is setup, never a document here (VAN-3068). */
export type LibraryForm = Exclude<DocumentForm, 'kind'>;
export const LIBRARY_FORMS: readonly LibraryForm[] = ['diagram', 'board', 'pages', 'guide', 'deck', 'roadmap', 'style'];
export const FORM_WORD: Record<LibraryForm, string> = { diagram: 'Diagram', board: 'Whiteboard', pages: 'Pages', guide: 'Guide', deck: 'Deck', roadmap: 'Roadmap', style: 'Style' };

/** What the Kind filter picks: a form of document, or the records. */
export type LibraryKind = LibraryForm | 'record';
export type LibraryShow = 'starred' | 'shared' | 'archived' | 'agents';
const SHOWS: readonly LibraryShow[] = ['starred', 'shared', 'archived', 'agents'];
/** What an empty list says, and the way out it names, for each thing `is:` asks. */
export const SHOW_NONE: Record<LibraryShow, readonly [string, string]> = {
  starred: ['No starred documents here.', 'Star a document from its row and it stays here, and in Starred in the Spaces panel.'],
  shared: ['Nothing shared with you here.', 'Take a filter off the bar, or try another view.'],
  archived: ['Nothing archived here.', 'Archive a page from the line under its title when nobody should follow it any more.'],
  agents: ['No pages for agents here.', 'Mark a page for agents only from the line under its title.'],
};
export type Sort = 'recent' | 'name';
/** How the list draws its documents: rows, or tiles with their pictures. */
export type LibraryLook = 'list' | 'tiles';

/** What the address asks the Library to show. The space is the place, as a space's Docs; the rest is the query in the bar. */
export interface LibraryQuery {
  readonly kind?: LibraryKind;
  readonly space?: string;
  readonly show?: LibraryShow;
  readonly folder?: string;
  readonly sort: Sort;
  /** Only documents the reader made. */
  readonly mine?: true;
  /** When it changed, in the item query's words: today, yesterday, -7d, a day, or a range. */
  readonly updated?: string;
  /** Words its name holds, each of them. */
  readonly words: readonly string[];
  readonly look: LibraryLook;
  /** Why the bar's query does not read. */
  readonly error?: string;
}

/** The word a `kind:` clause gives each kind, one or many. */
const KIND_OF: Readonly<Record<string, LibraryKind>> = { diagram: 'diagram', diagrams: 'diagram', whiteboard: 'board', whiteboards: 'board', board: 'board', page: 'pages', pages: 'pages', guide: 'guide', guides: 'guide', deck: 'deck', decks: 'deck', roadmap: 'roadmap', roadmaps: 'roadmap', style: 'style', styles: 'style', record: 'record', records: 'record' };
/** The word the bar writes for each kind. */
const KIND_WORD: Record<LibraryKind, string> = { board: 'whiteboard', diagram: 'diagram', pages: 'pages', guide: 'guide', deck: 'deck', roadmap: 'roadmap', style: 'style', record: 'record' };
/** What the bar reads, said when it reads something else. */
export const LIBRARY_HINT = 'space:, kind:, owner: me, is: starred or archived, updated: -7d';

type Reading = { -readonly [K in keyof LibraryQuery]?: LibraryQuery[K] };

/** The bar's query, read with the item query's own words (VAN-3042): the fields a document has, and words its name holds. */
function readQuery(text: string): Reading {
  let pq: ParsedQuery;
  try {
    pq = parseQuery(text);
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'That query does not read.' };
  }
  const out: Reading = { words: pq.words };
  const wrong = (why: string): Reading => ({ error: why });
  if (pq.any?.length) return wrong('The Library reads its clauses side by side, with no or.');
  for (const c of pq.clauses) {
    if (c.not) return wrong(`The Library takes no - before ${c.field}:.`);
    const v = c.value.toLowerCase();
    if (c.field === 'workspace') out.space = c.value;
    else if (c.field === 'kind' && KIND_OF[v]) out.kind = KIND_OF[v];
    else if (c.field === 'owner' && v === 'me') out.mine = true;
    else if (c.field === 'is' && SHOWS.some((s) => s === v)) out.show = v as LibraryShow;
    else if (c.field === 'updated') out.updated = c.value;
    else return wrong(`${c.field}: ${c.value} is not something a document has. The Library reads ${LIBRARY_HINT}.`);
  }
  if (pq.sort?.by === 'key') out.sort = 'name';
  return out;
}

/** Reads the Library's address: the space, the folder, the look, and the bar's query; the old one-filter fields still read. */
export function libraryQuery(q: Readonly<Record<string, string | undefined>>): LibraryQuery {
  const kind = q['kind'] === 'record' ? 'record' : LIBRARY_FORMS.find((f) => f === q['kind']);
  const show = SHOWS.find((s) => s === q['show']);
  const r = q['query']?.trim() ? readQuery(q['query']) : {};
  const space = r.space ?? q['space'];
  return {
    ...(kind ? { kind } : {}),
    ...(show ? { show } : {}),
    sort: q['sort'] === 'name' ? 'name' : 'recent',
    ...r,
    ...(space ? { space } : {}),
    ...(q['folder'] && space ? { folder: q['folder'] } : {}),
    words: r.words ?? [],
    look: q['look'] === 'tiles' ? 'tiles' : 'list',
  };
}

/** The bar's query for these filters: every one but the space and the folder, which are the place. */
export function libraryText(q: { readonly [K in 'kind' | 'mine' | 'show' | 'updated']?: LibraryQuery[K] | undefined } & Pick<LibraryQuery, 'words' | 'sort'>): string {
  const quoted = (w: string): string => (/\s/.test(w) ? `"${w}"` : w);
  return [q.kind ? `kind: ${KIND_WORD[q.kind]}` : '', q.mine ? 'owner: me' : '', q.show ? `is: ${q.show}` : '', q.updated ? `updated: ${q.updated}` : '', ...q.words.map(quoted), q.sort === 'name' ? 'sort: key' : ''].filter(Boolean).join(' ');
}

/** The Library's address with these filters; an empty value takes one away. */
export function libraryHref(q: LibraryQuery, change: { readonly [K in 'kind' | 'space' | 'show' | 'folder' | 'mine' | 'updated']?: LibraryQuery[K] | undefined } & { readonly sort?: Sort | undefined; readonly look?: LibraryLook; readonly query?: string } = {}): string {
  const has = (k: keyof typeof change): boolean => Object.prototype.hasOwnProperty.call(change, k);
  const space = has('space') ? change.space : q.space;
  const folder = space && (has('folder') ? change.folder : q.folder);
  const text = change.query ?? libraryText({ kind: has('kind') ? change.kind : q.kind, mine: has('mine') ? change.mine : q.mine, show: has('show') ? change.show : q.show, updated: has('updated') ? change.updated : q.updated, words: q.words, sort: change.sort ?? q.sort });
  const look = change.look ?? q.look;
  const p = new URLSearchParams();
  if (space) p.set('space', space);
  if (folder) p.set('folder', folder);
  if (text) p.set('query', text);
  if (look === 'tiles') p.set('look', look);
  const s = p.toString();
  return s ? `/library?${s}` : '/library';
}

/** One document as the Library lists it. */
export interface LibraryDoc {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly form: LibraryForm;
  /** The slug of the space that holds it. */
  readonly space: string;
  readonly folderId: string | null;
  readonly starred: boolean;
  /** When it last changed, as an ISO instant. */
  readonly updatedAt: string;
  /** Who wrote it last, or else who made it. */
  readonly who?: string;
  /** What it holds, in its form's word: "12 views". */
  readonly held: string;
  /** A picture of it exists for its card. */
  readonly thumb: boolean;
  /** The worker has drawn its head version. */
  readonly rendered: boolean;
  /** Boxes out of step with their sources. */
  readonly drift: number;
  /** The sources it is live from. */
  readonly sources: readonly string[];
  /** The reader may delete it, by its space's rule. */
  readonly deletable: boolean;
  /** The reader made it. */
  readonly mine: boolean;
  /** Out of the main list, and why: shown only when asked for (VAN-3046). */
  readonly aside?: 'archived' | 'agents';
}

/** One space the reader belongs to: the Library lists the ones that hold a document, and offers a new one in any it writes. */
export interface LibrarySpace {
  readonly slug: string;
  /** "Your space" for the reader's own; its own name otherwise. */
  readonly name: string;
  /** The scopes above it, root first. */
  readonly path: readonly string[];
  readonly author: boolean;
  /** The reader's personal space: its group comes first. */
  readonly mine: boolean;
  /** The reader's own space or the restricted area inside it: never "shared with you". */
  readonly own: boolean;
  /** The reader's own restricted area (VAN-2025): its documents can be copied out without the restricted blocks. */
  readonly restricted: boolean;
}

/** One folder of the narrowed space. */
export interface LibraryFolder {
  readonly id: string;
  /** Its names from the top folder down to it. */
  readonly name: string;
  /** Its own name. */
  readonly leaf: string;
  /** The folder it sits in, by id; null at the top. */
  readonly parent: string | null;
  /** The documents it holds, the folders inside it included. */
  readonly count: number;
  /** Itself and every folder inside it, by id. */
  readonly tree: readonly string[];
  /** The page template it names itself, which its pages and new ones take. */
  readonly template: string | null;
}

/** A record decided lately, as the Library lists it. */
export interface LibraryRecord {
  readonly ref: string;
  readonly title: string;
  /** The slug of the space that holds its registry. */
  readonly space: string;
  readonly registry: string;
  /** The day it was decided. */
  readonly on: string;
  readonly href: string;
}

export interface LibraryModel {
  readonly query: LibraryQuery;
  readonly documents: readonly LibraryDoc[];
  /** Records accepted lately, newest first. */
  readonly records: readonly LibraryRecord[];
  /** The first instant of today on the hub's clock: what changed since sits under Today. */
  readonly todayStart: string;
  readonly spaces: readonly LibrarySpace[];
  /** The reader's starred spaces, in their order. */
  readonly starredSpaces: readonly string[];
  /** The narrowed space's folders. */
  readonly folders?: readonly LibraryFolder[];
  /** The bundles the reader reads, stewards, or may ask for (VAN-3049). */
  readonly bundles: readonly BundleCard[];
  /** The query bar, which reads the item query's words (VAN-3042). */
  readonly bar: FilterBar;
  /** The views across the top: each is a query the bar holds. */
  readonly views: WorkViews;
  /** The hub's people have file tools, so the Library has a tab of the reader's own files (VAN-5028). */
  readonly files?: boolean;
}

/** The Library's views, each a query in the bar's words. */
export const LIBRARY_VIEWS: readonly { readonly text: string; readonly query: string }[] = [
  { text: 'Recent', query: '' },
  { text: 'Mine', query: 'owner: me' },
  { text: 'Diagrams', query: 'kind: diagram' },
  { text: 'Pages', query: 'kind: pages' },
  { text: 'Decks', query: 'kind: deck' },
];

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function docUrl(space: string, slug: string): string {
  return `/w/${encodeURIComponent(space)}/${encodeURIComponent(slug)}`;
}

/** The documents the filters keep, before the kind filter (its counts are drawn from these). */
export function narrowed(m: LibraryModel): LibraryDoc[] {
  const q = m.query;
  const spaces = new Map(m.spaces.map((s) => [s.slug, s]));
  const tree = q.folder ? (m.folders?.find((f) => f.id === q.folder)?.tree ?? [q.folder]) : undefined;
  const changed = changedWindow(q.updated, m.todayStart);
  return m.documents.filter((d) => {
    const s = spaces.get(d.space);
    if (!s) return false;
    if (q.space && d.space !== q.space) return false;
    if (tree && !(d.folderId !== null && tree.includes(d.folderId))) return false;
    if (d.aside !== (q.show === 'archived' || q.show === 'agents' ? q.show : undefined) && q.show !== 'starred') return false;
    if (q.show === 'starred' && !d.starred) return false;
    if (q.show === 'shared' && s.own) return false;
    if (q.mine && !d.mine) return false;
    if (changed && !(d.updatedAt >= changed.from && d.updatedAt < changed.to)) return false;
    const name = d.name.toLowerCase();
    return q.words.every((w) => name.includes(w.toLowerCase()));
  });
}

/** The instants a document's change must fall between, from the bar's updated: and today; none when it says none or does not read. */
function changedWindow(updated: string | undefined, todayStart: string): { readonly from: string; readonly to: string } | undefined {
  if (!updated) return undefined;
  // A day starts when the hub's today starts, so a day in the bar is the hub's day, never UTC's.
  const today = todayStart.slice(0, 10);
  const at = (day: string): string => new Date(Date.parse(todayStart) + Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)).toISOString();
  try {
    const r = dateRange('updated', updated, today);
    return { from: r.from ? at(r.from) : '', to: r.to ? at(r.to) : '9999' };
  } catch {
    return undefined;
  }
}

/** What the same place keeps out of its list: how many archived documents, and how many for agents. */
export function asides(m: LibraryModel): { readonly archived: number; readonly agents: number } {
  const count = (show: 'archived' | 'agents'): number => narrowed({ ...m, query: { ...m.query, show } }).length;
  return { archived: count('archived'), agents: count('agents') };
}

/** What the list shows, in its groups. */
export interface LibrarySections {
  /** Shared documents that changed today. */
  readonly today: readonly LibraryDoc[];
  /** Records decided lately. */
  readonly records: readonly LibraryRecord[];
  /** Shared documents before today, or every document when sorted by name. */
  readonly earlier: readonly LibraryDoc[];
  /** The reader's own pages, apart; none when the Library is narrowed to one space. */
  readonly own: readonly LibraryDoc[];
}

/** The records the filters keep: none for a kind of document, starred, shared, or a folder. */
export function keptRecords(m: LibraryModel): LibraryRecord[] {
  const q = m.query;
  if ((q.kind && q.kind !== 'record') || q.show || q.folder || q.mine) return [];
  const changed = changedWindow(q.updated, m.todayStart);
  return m.records.filter((r) => (!q.space || r.space === q.space) && (!changed || (`${r.on}T00:00:00.000Z` >= changed.from && `${r.on}T00:00:00.000Z` < changed.to)) && q.words.every((w) => r.title.toLowerCase().includes(w.toLowerCase())));
}

/** The kept documents of the chosen kind, sorted, in their groups; your own pages apart unless the list is one space's. */
export function sections(m: LibraryModel, kept: readonly LibraryDoc[]): LibrarySections {
  const q = m.query;
  const shown = q.kind === 'record' ? [] : q.kind ? kept.filter((d) => d.form === q.kind) : kept;
  const sorted = q.sort === 'name' ? [...shown].sort((a, b) => a.name.localeCompare(b.name)) : [...shown].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const own = new Set(m.spaces.filter((s) => s.own).map((s) => s.slug));
  const apart = !q.space && !q.show && !q.mine;
  const shared = apart ? sorted.filter((d) => !own.has(d.space)) : sorted;
  const fresh = q.sort === 'recent' ? shared.filter((d) => d.updatedAt >= m.todayStart) : [];
  return { today: fresh, records: keptRecords(m), earlier: shared.filter((d) => !fresh.includes(d)), own: apart ? sorted.filter((d) => own.has(d.space)) : [] };
}

/** The page's title: Starred, Shared with you, a space's documents, or the Library. */
export function libraryTitle(q: LibraryQuery, here: LibrarySpace | undefined): string {
  return q.show === 'starred' ? 'Starred' : q.show === 'shared' ? 'Shared with you' : q.show === 'archived' ? 'Archived' : q.show === 'agents' ? 'For agents' : here ? `${here.name} documents` : 'Library';
}
