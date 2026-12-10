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

/** The forms the Library lists; a kind's definition is setup, never a document here (VAN-3068). */
export type LibraryForm = Exclude<DocumentForm, 'kind'>;
export const LIBRARY_FORMS: readonly LibraryForm[] = ['diagram', 'pages', 'deck', 'roadmap', 'style'];
export const FORM_WORD: Record<LibraryForm, string> = { diagram: 'Diagram', pages: 'Pages', deck: 'Deck', roadmap: 'Roadmap', style: 'Style' };

/** What the Kind filter picks: a form of document, or the records. */
export type LibraryKind = LibraryForm | 'record';
export type LibraryShow = 'starred' | 'shared';
export type Sort = 'recent' | 'name';

/** What the address asks the Library to show. */
export interface LibraryQuery {
  readonly kind?: LibraryKind;
  readonly space?: string;
  readonly show?: LibraryShow;
  readonly folder?: string;
  readonly sort: Sort;
}

/** Reads the Library's filters from an address's query; anything it does not know is left out. */
export function libraryQuery(q: Readonly<Record<string, string | undefined>>): LibraryQuery {
  const kind = q['kind'] === 'record' ? 'record' : LIBRARY_FORMS.find((f) => f === q['kind']);
  const show = q['show'] === 'starred' || q['show'] === 'shared' ? q['show'] : undefined;
  return {
    ...(kind ? { kind } : {}),
    ...(q['space'] ? { space: q['space'] } : {}),
    ...(show ? { show } : {}),
    ...(q['folder'] && q['space'] ? { folder: q['folder'] } : {}),
    sort: q['sort'] === 'name' ? 'name' : 'recent',
  };
}

/** The Library's address with these filters; an empty value takes one away. */
export function libraryHref(q: LibraryQuery, change: Partial<Record<keyof LibraryQuery, string | undefined>> = {}): string {
  const next: Record<string, string | undefined> = { kind: q.kind, space: q.space, show: q.show, folder: q.folder, sort: q.sort === 'recent' ? undefined : q.sort, ...change };
  if (!next['space']) delete next['folder'];
  const p = new URLSearchParams();
  for (const key of ['kind', 'space', 'folder', 'show', 'sort']) if (next[key] && !(key === 'sort' && next[key] === 'recent')) p.set(key, next[key]!);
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
    if (q.show === 'starred' && !d.starred) return false;
    if (q.show === 'shared' && s.own) return false;
    return true;
  });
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
  if ((q.kind && q.kind !== 'record') || q.show || q.folder) return [];
  return m.records.filter((r) => !q.space || r.space === q.space);
}

/** The kept documents of the chosen kind, sorted, in their groups; your own pages apart unless the list is one space's. */
export function sections(m: LibraryModel, kept: readonly LibraryDoc[]): LibrarySections {
  const q = m.query;
  const shown = q.kind === 'record' ? [] : q.kind ? kept.filter((d) => d.form === q.kind) : kept;
  const sorted = q.sort === 'name' ? [...shown].sort((a, b) => a.name.localeCompare(b.name)) : [...shown].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const own = new Set(m.spaces.filter((s) => s.own).map((s) => s.slug));
  const apart = !q.space && !q.show;
  const shared = apart ? sorted.filter((d) => !own.has(d.space)) : sorted;
  const fresh = q.sort === 'recent' ? shared.filter((d) => d.updatedAt >= m.todayStart) : [];
  return { today: fresh, records: keptRecords(m), earlier: shared.filter((d) => !fresh.includes(d)), own: apart ? sorted.filter((d) => own.has(d.space)) : [] };
}

/** The page's title: Starred, Shared with you, a space's documents, or the Library. */
export function libraryTitle(q: LibraryQuery, here: LibrarySpace | undefined): string {
  return q.show === 'starred' ? 'Starred' : q.show === 'shared' ? 'Shared with you' : here ? `${here.name} documents` : 'Library';
}
