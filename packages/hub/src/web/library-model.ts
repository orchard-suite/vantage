/**
 * The Library's model (VAN-5017): every document the reader may open,
 * each space that holds one, and what the address asks for. One page
 * replaces All documents, Starred, Shared with you, and each space's
 * Documents tab: the kind, space, owner, and show filters narrow it, a
 * space's folders appear when the Library is narrowed to that space, and
 * Starred holds the starred documents beside the starred spaces. Pure, so
 * the page in the browser narrows and groups with the same rules.
 */
import type { DocumentForm } from '../documents/form-words.ts';
import type { BundleCard } from '../bundles/cards.ts';

/** The forms the Library lists; a kind's definition is setup, never a document here (VAN-3068). */
export type LibraryForm = Exclude<DocumentForm, 'kind'>;
export const LIBRARY_FORMS: readonly LibraryForm[] = ['diagram', 'pages', 'deck', 'roadmap', 'style'];
export const FORM_WORD: Record<LibraryForm, string> = { diagram: 'Diagram', pages: 'Pages', deck: 'Deck', roadmap: 'Roadmap', style: 'Style' };

export type LibraryShow = 'starred' | 'shared';
export type Sort = 'recent' | 'name';
export type Layout = 'grid' | 'list';

/** What the address asks the Library to show. */
export interface LibraryQuery {
  readonly kind?: LibraryForm;
  readonly space?: string;
  readonly owner?: string;
  readonly show?: LibraryShow;
  readonly folder?: string;
  readonly sort: Sort;
  readonly layout: Layout;
}

/** Reads the Library's filters from an address's query; anything it does not know is left out. */
export function libraryQuery(q: Readonly<Record<string, string | undefined>>): LibraryQuery {
  const kind = LIBRARY_FORMS.find((f) => f === q['kind']);
  const show = q['show'] === 'starred' || q['show'] === 'shared' ? q['show'] : undefined;
  return {
    ...(kind ? { kind } : {}),
    ...(q['space'] ? { space: q['space'] } : {}),
    ...(q['owner'] ? { owner: q['owner'] } : {}),
    ...(show ? { show } : {}),
    ...(q['folder'] && q['space'] ? { folder: q['folder'] } : {}),
    sort: q['sort'] === 'name' ? 'name' : 'recent',
    layout: q['layout'] === 'list' ? 'list' : 'grid',
  };
}

/** The Library's address with these filters; an empty value takes one away. */
export function libraryHref(q: LibraryQuery, change: Partial<Record<keyof LibraryQuery, string | undefined>> = {}): string {
  const next: Record<string, string | undefined> = { kind: q.kind, space: q.space, owner: q.owner, show: q.show, folder: q.folder, sort: q.sort === 'recent' ? undefined : q.sort, layout: q.layout === 'grid' ? undefined : q.layout, ...change };
  if (!next['space']) delete next['folder'];
  const p = new URLSearchParams();
  for (const key of ['kind', 'space', 'folder', 'owner', 'show', 'sort', 'layout']) if (next[key] && !(key === 'sort' && next[key] === 'recent') && !(key === 'layout' && next[key] === 'grid')) p.set(key, next[key]!);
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
  /** Who made it: the Owner filter. */
  readonly owner?: string;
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
  /** The documents it holds, the folders inside it included. */
  readonly count: number;
  /** Itself and every folder inside it, by id. */
  readonly tree: readonly string[];
}

export interface LibraryModel {
  readonly query: LibraryQuery;
  readonly documents: readonly LibraryDoc[];
  readonly spaces: readonly LibrarySpace[];
  /** The reader's starred spaces, in their order. */
  readonly starredSpaces: readonly string[];
  /** The narrowed space's folders. */
  readonly folders?: readonly LibraryFolder[];
  /** The bundles the reader reads, stewards, or may ask for (VAN-3049). */
  readonly bundles: readonly BundleCard[];
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function docUrl(space: string, slug: string): string {
  return `/w/${encodeURIComponent(space)}/${encodeURIComponent(slug)}`;
}

/** The documents the filters keep, before the kind filter (its counts are drawn from these). */
export function narrowed(m: LibraryModel): LibraryDoc[] {
  const q = m.query;
  const spaces = new Map(m.spaces.map((s) => [s.slug, s]));
  const tree = q.folder ? (m.folders?.find((f) => f.id === q.folder)?.tree ?? [q.folder]) : undefined;
  return m.documents.filter((d) => {
    const s = spaces.get(d.space);
    if (!s) return false;
    if (q.space && d.space !== q.space) return false;
    if (tree && !(d.folderId !== null && tree.includes(d.folderId))) return false;
    if (q.owner && d.owner !== q.owner) return false;
    if (q.show === 'starred' && !d.starred) return false;
    if (q.show === 'shared' && s.own) return false;
    return true;
  });
}

/** One space's documents under its head. */
export interface LibraryGroup {
  readonly space: LibrarySpace;
  readonly documents: readonly LibraryDoc[];
}

/** What the page lists: the kept documents of the chosen kind, sorted, by space; your own space first, then by name, so the groups stay put as documents change. */
export function groups(m: LibraryModel, kept: readonly LibraryDoc[]): LibraryGroup[] {
  const q = m.query;
  const shown = q.kind ? kept.filter((d) => d.form === q.kind) : kept;
  const sorted = q.sort === 'name' ? [...shown].sort((a, b) => a.name.localeCompare(b.name)) : shown;
  const spaces = new Map(m.spaces.map((s) => [s.slug, s]));
  const by = new Map<string, LibraryDoc[]>();
  for (const d of sorted) {
    const list = by.get(d.space);
    if (list) list.push(d);
    else by.set(d.space, [d]);
  }
  return [...by]
    .map(([slug, documents]) => ({ space: spaces.get(slug)!, documents }))
    .sort((a, b) => Number(b.space.mine) - Number(a.space.mine) || a.space.name.localeCompare(b.space.name));
}

/** The page's title: Starred, Shared with you, a space's documents, or the Library. */
export function libraryTitle(q: LibraryQuery, here: LibrarySpace | undefined): string {
  return q.show === 'starred' ? 'Starred' : q.show === 'shared' ? 'Shared with you' : here ? `${here.name} documents` : 'Library';
}
