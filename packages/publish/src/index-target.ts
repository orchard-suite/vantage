/**
 * Index targets (VAN-3084): the other half of publishing for search. A
 * publish target takes drawn files; an index target takes the things a
 * person may open, each as one indexed item with its access list, and
 * keeps an enterprise search index equal to them. Every index is the same
 * small interface, so a second index is one file. The two collections and
 * their schemas are data here, so every target registers the same ones.
 */
import type { ZodType } from 'zod';
import type { TargetContext } from './target.ts';

/** Where an item goes: pages, decision records, and journals in one; tracked items in the other, so tickets never outrank documents. */
export type IndexCollection = 'documents' | 'work';

/** The kinds of thing that are indexed. */
export type IndexKind = 'page' | 'record' | 'journal' | 'item';

/** The meaning an index gives a property, so its assistant shows it as a title, opens it as a link, or draws it as an icon. */
export type SemanticLabel = 'title' | 'url' | 'iconUrl';

export interface IndexProperty {
  readonly name: string;
  readonly type: 'string' | 'dateTime';
  /** Words in it are searched. */
  readonly searchable?: boolean;
  /** It can be filtered on. */
  readonly queryable?: boolean;
  /** It comes back with a result. */
  readonly retrievable?: boolean;
  /** It can be grouped and counted. */
  readonly refinable?: boolean;
  readonly label?: SemanticLabel;
}

export interface IndexSchema {
  readonly collection: IndexCollection;
  /** What the collection holds, for the index's admin. */
  readonly description: string;
  readonly properties: readonly IndexProperty[];
}

const FILTERS: readonly IndexProperty[] = [
  { name: 'workspace', type: 'string', queryable: true, retrievable: true, refinable: true },
  { name: 'kind', type: 'string', queryable: true, retrievable: true, refinable: true },
  { name: 'state', type: 'string', queryable: true, retrievable: true, refinable: true },
  { name: 'date', type: 'dateTime', queryable: true, retrievable: true, refinable: true },
  { name: 'owner', type: 'string', queryable: true, retrievable: true, refinable: true },
  { name: 'source', type: 'string', queryable: true, retrievable: true, refinable: true },
];

const LABELLED: readonly IndexProperty[] = [
  { name: 'title', type: 'string', searchable: true, retrievable: true, label: 'title' },
  { name: 'url', type: 'string', retrievable: true, label: 'url' },
  { name: 'iconUrl', type: 'string', retrievable: true, label: 'iconUrl' },
];

/** The schema of each collection, as every target registers it. A change here is a new schema version. */
export const INDEX_SCHEMAS: Readonly<Record<IndexCollection, IndexSchema>> = {
  documents: { collection: 'documents', description: 'Vantage pages, decision records, and journals', properties: [...LABELLED, ...FILTERS] },
  work: { collection: 'work', description: 'Vantage tracked items', properties: [...LABELLED, ...FILTERS] },
};

/** The collection each kind of thing goes to. */
export const collectionOf = (kind: IndexKind): IndexCollection => (kind === 'item' ? 'work' : 'documents');

/**
 * One grant on an item, in the identity provider's own terms, so the
 * target only maps it to its index's: a person by their object id, an
 * identity-provider group by its id, or the group of a workspace's members
 * that the target keeps for the index (`syncMembers`).
 */
export type AccessEntry =
  | { readonly kind: 'person'; readonly objectId: string }
  | { readonly kind: 'group'; readonly groupId: string }
  | { readonly kind: 'members'; readonly workspaceId: string };

/** A change to the people in one workspace's members group, by object id. */
export interface MembersChange {
  readonly workspaceId: string;
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

export interface IndexProperties {
  readonly title: string;
  readonly url: string;
  readonly iconUrl: string;
  /** The workspace's slug. */
  readonly workspace: string;
  readonly kind: IndexKind;
  /** A record's status, an item's state; empty for a page or a journal day. */
  readonly state: string;
  /** When it last changed, as an ISO time. */
  readonly date: string;
  /** Who answers for it, by email or team; empty when nobody does. */
  readonly owner: string;
  /** Where it is kept: `vantage`, or the system and key a mirror reads it from (`jira PROJ-123`). */
  readonly source: string;
}

export interface IndexedItem {
  /** Stable across saves: letters, digits, and `_` only. */
  readonly id: string;
  readonly collection: IndexCollection;
  readonly properties: IndexProperties;
  /** The text that is searched, as plain text or Markdown. */
  readonly content: string;
  /** Who may find it; never empty. */
  readonly acl: readonly AccessEntry[];
}

export type IndexChange = { readonly op: 'put'; readonly item: IndexedItem } | { readonly op: 'remove'; readonly id: string; readonly collection: IndexCollection };

export interface IndexResult {
  /** The ids the index took. */
  readonly done: readonly string[];
  /** The ids it refused, each with why; they are tried again. */
  readonly failed: readonly { readonly id: string; readonly reason: string }[];
}

/** What an index answered about the ids it was asked for. */
export interface Held {
  readonly held: ReadonlySet<string>;
  /** Ids it gave no answer for, each with why. */
  readonly unknown: ReadonlyMap<string, string>;
}

export interface IndexTarget<C = unknown> {
  readonly id: string;
  readonly description: string;
  readonly configSchema: ZodType<C>;
  /** Registers each collection's schema and resolves once the index is ready to take items. */
  register(ctx: TargetContext<C>, schemas: readonly IndexSchema[]): Promise<void>;
  /** Applies changes in the order given. A thrown error fails all of them. */
  apply(ctx: TargetContext<C>, changes: readonly IndexChange[]): Promise<IndexResult>;
  /** Makes each workspace's members group exist in every collection and adds and removes the people named. Done and failed name workspace ids. */
  syncMembers(ctx: TargetContext<C>, changes: readonly MembersChange[]): Promise<IndexResult>;
  /** Which of these ids the index holds in a collection, so a nightly pass compares both sides. An id it would not answer for, after its own retries, is unknown, and is asked again next pass. */
  held(ctx: TargetContext<C>, collection: IndexCollection, ids: readonly string[]): Promise<Held>;
  /** Each person's object id in the identity provider, by email, for people the hub has none for. An email with no match, or more than one, is left out: never guessed. */
  objectIds(ctx: TargetContext<C>, emails: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

export class IndexTargetRegistry {
  private readonly targets = new Map<string, IndexTarget>();
  register<C>(t: IndexTarget<C>): this {
    this.targets.set(t.id, t as IndexTarget);
    return this;
  }
  get(id: string): IndexTarget | undefined {
    return this.targets.get(id);
  }
  list(): readonly { id: string; description: string }[] {
    return [...this.targets.values()].map((t) => ({ id: t.id, description: t.description }));
  }
}

/** The id of a change, whichever its op. */
export const changeId = (c: IndexChange): string => (c.op === 'put' ? c.item.id : c.id);
