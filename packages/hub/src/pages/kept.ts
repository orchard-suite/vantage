/**
 * Who keeps a page and when it was last read whole (VAN-3047). A document
 * that holds pages has one row, `page_keep`, made by the save that first
 * gives it one: its owner, a person; whether that owner's agents may
 * propose the change it needs; how long a person's read of it holds; and
 * the last read, with who and when. Each act is an event that stays.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { EvidenceTie } from '@vantage/model';
import type { DocumentForm } from '../documents/form.ts';

/** How long a person's read of a page holds where nobody set another window, in days. */
export const WINDOW_DAYS = 180;

/** What a save reads of a document's pages: the things they embed, the items their words name, and the code they rest on. */
export interface PageFacts {
  /** Each thing a page embeds, by the doc view that shows it and the address as written. */
  readonly embeds: readonly { readonly view: string; readonly address: string }[];
  /** Each key of an item or a record a page's words hold. */
  readonly names: readonly { readonly view: string; readonly key: string }[];
  readonly repository?: string;
  readonly ties: readonly EvidenceTie[];
}

/** One thing that changed under a page since it was last read whole. */
export interface Reason {
  readonly kind: 'code' | 'record' | 'item' | 'embed';
  /** What changed: the box or section the code is under, a record's citation, an item's key, or an embed's address. */
  readonly what: string;
  /** When it changed, as an ISO time. */
  readonly at: string;
  /** The record that superseded it, or what the item came to. */
  readonly now?: string;
  /** The commits that moved past the page's evidence, newest last. */
  readonly commits?: readonly { readonly sha: string; readonly title?: string }[];
}

export interface KeepRow {
  readonly document_id: string;
  readonly org_id: string;
  readonly owner_id: string | null;
  readonly agents: boolean;
  readonly window_days: number | null;
  readonly began_at: Date;
  readonly confirmed_at: Date | null;
  readonly confirmed_by: string | null;
  readonly due_at: Date | null;
  readonly repository: string | null;
  readonly ties: readonly EvidenceTie[];
  readonly moved: readonly Reason[];
  readonly reasons: readonly Reason[];
  readonly stale_since: Date | null;
  readonly read_version_id: string | null;
}

/** The forms whose documents are kept as pages: a page beside a diagram or a deck is a page too. */
const KEPT: ReadonlySet<DocumentForm> = new Set<DocumentForm>(['pages', 'guide', 'diagram', 'deck']);

export const isKept = (form: DocumentForm, hasPages: boolean): boolean => hasPages && KEPT.has(form);

export const keepOf = (db: Db, documentId: string): Promise<KeepRow | undefined> => maybe<KeepRow>(db, 'select * from page_keep where document_id = $1', [documentId]);

/** A person's own space, whose pages have no window unless they set one and never file work. */
export const OWN_SPACE = "(w.kind = 'personal' or (w.kind = 'area' and w.owner_user_id is not null))";

/** Who keeps a page (`k` page_keep, `d` documents, `w` workspaces): the owner someone set, else who made it, else whose space it is; one who left keeps nothing. */
const HERE = (id: string): string => `(select u.id from users u where u.id = ${id} and u.disabled_at is null)`;
export const OWNER = `coalesce(${HERE('k.owner_id')}, ${HERE('d.created_by')}, ${HERE('w.owner_user_id')})`;

/** When a page's window ends (`$n` is the default in days). */
export const DUE = (n: string): string =>
  `(select greatest(k.began_at, k.confirmed_at) + make_interval(days => x.days) from (select coalesce(k.window_days, case when ${OWN_SPACE} then 0 else ${n}::int end) as days) x where x.days > 0)`;

/** Whether a page is out of date now (`k` page_keep). */
export const STALE_NOW = '(k.stale_since is not null or k.due_at < now())';

/** Notes one act on a page's keeping. */
export async function pageEvent(tx: Db, e: { readonly orgId: string; readonly documentId: string; readonly type: 'owner' | 'agents' | 'window' | 'confirmed'; readonly data?: Readonly<Record<string, unknown>>; readonly userId: string; readonly versionId: string | null }): Promise<void> {
  await tx.query('insert into page_events (org_id, document_id, type, data, user_id, version_id) values ($1, $2, $3, $4, $5, $6)', [e.orgId, e.documentId, e.type, JSON.stringify(e.data ?? {}), e.userId, e.versionId]);
}

export type PageContext = Pick<AppContext, 'db' | 'blob' | 'log'>;
