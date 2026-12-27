/**
 * An answer's version (VAN-3123, "Answers that have not changed"): the
 * frame around every page, and in time a page's own model or an agent's
 * read, carries one, and a caller that holds the current one is told so
 * with no answer built.
 *
 * A version is made of numbers that move when what the answer shows moves,
 * and stand still otherwise (migration 0322):
 *
 * - The organization's numbers for each set the answer reads
 *   (`shared_versions`): the held facts (held.ts), and the sets below.
 * - The reader's own number, moved by a write to their own rows, and their
 *   Inbox row's number, moved when its content changes. The soonest of
 *   their snoozes to run out comes with them: one that runs out changes the
 *   Inbox with no write.
 * - Whatever else the answer depends on, which its caller names: the
 *   release, the day, the session's token.
 *
 * A session's or a token's sign-in carries all of these in its own read
 * (`readerColumn`), so a browser that holds the current answer costs that
 * one statement. Read on a read copy, they come from the copy, in one
 * statement: an answer read there is never older than its version.
 */
import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { currentWork } from '../load/work.ts';
import { carriedNumbers, numbersAt, numbersColumn, SETS } from './held.ts';

/** Every set an answer's version may read, and the tables whose writes move each. `items` moves as the worker folds the feed (models/kind-counts.ts). */
export const VERSIONED = {
  ...SETS,
  reach: ['person_managers', 'analytics_grants'],
  settings: ['orgs', 'org_prefs', 'agents', 'standing_delegations', 'job_installs', 'decision_registries'],
  documents: ['documents', 'folders', 'things', 'restrictions', 'sensitive_marks', 'bundle_members'],
  records: ['decisions', 'standard_editions'],
  journals: ['journal_days'],
  items: ['item_rows', 'item_events', 'item_links', 'kind_counts'],
} as const satisfies Record<string, readonly string[]>;

export type Versioned = keyof typeof VERSIONED;

/** The tables whose writes move the reader's own numbers. */
export const READER_TABLES: readonly string[] = ['person_prefs', 'workspace_favorites', 'stars', 'recent_visits', 'item_snoozes', 'catalog_waits', 'desk_rows', 'desk_wanted'];

interface ReaderNumbers {
  readonly reader: number | null;
  /** The Inbox row's number; none while the reader has no row, and their Inbox is read from its sources. */
  readonly desk: number | null;
  /** The reader's own write waits on their row: a read that waits too long reads the sources. */
  readonly stale: boolean;
  readonly wakes: string | null;
}

/** The reader's own numbers, as one column a sign-in's read carries for the person `user` names. */
export const readerColumn = (user: string): string =>
  `json_build_object('reader', (select n from reader_versions where user_id = ${user}), 'desk', (select n from desk_rows where user_id = ${user}), 'stale', (select own from desk_wanted where user_id = ${user}), 'wakes', (select min(until) from item_snoozes where user_id = ${user} and until > now())) as reader_numbers`;

const readerKey = (db: Db, userId: string): string => `reader-numbers\n${db.copy ? 'copy' : 'main'}\n${userId}`;

const readerOf = (raw: Partial<Record<keyof ReaderNumbers, unknown>>): ReaderNumbers => ({
  reader: raw.reader === null || raw.reader === undefined ? null : Number(raw.reader),
  desk: raw.desk === null || raw.desk === undefined ? null : Number(raw.desk),
  stale: raw.stale === true,
  wakes: typeof raw.wakes === 'string' ? raw.wakes : null,
});

/** Takes the reader's numbers a sign-in's read carried as the request's own. */
export async function carriedReader(db: Db, userId: string, carried: Partial<Record<keyof ReaderNumbers, unknown>>): Promise<void> {
  const loader = currentWork()?.loader;
  if (loader) await loader.once(readerKey(db, userId), READER_TABLES, async () => readerOf(carried));
}

/** The reader's numbers, with the organization's, in one statement when the sign-in carried none. */
function readerAt(db: Db, orgId: string, userId: string): Promise<ReaderNumbers> {
  return currentWork()!.loader!.once(readerKey(db, userId), READER_TABLES, async () => {
    const [row] = await db.query<{ shared_numbers: Record<string, number | string>; reader_numbers: Partial<Record<keyof ReaderNumbers, unknown>> }>(`select ${numbersColumn('$1')}, ${readerColumn('$2')}`, [orgId, userId]);
    await carriedNumbers(db, orgId, row!.shared_numbers);
    return readerOf(row!.reader_numbers);
  });
}

/**
 * The version of an answer made from these sets, the reader's own numbers,
 * and `parts`; with `inbox`, an answer that shows what the reader's Inbox
 * row holds. None where a version cannot be trusted: work that is no
 * request, a request that wrote one of its tables, an admin viewing as
 * someone, an agent's run, whose answer may wait on its own writes, or an
 * Inbox read from its sources, which have no number.
 */
export async function answerTag(db: Db, p: Principal, sets: readonly Versioned[], parts: readonly unknown[], opts: { readonly inbox?: boolean } = {}): Promise<string | undefined> {
  const loader = currentWork()?.loader;
  if (!loader || p.viewAs || p.run) return undefined;
  if (loader.wrote([...READER_TABLES, ...sets.flatMap((s) => VERSIONED[s])])) return undefined;
  const reader = await readerAt(db, p.orgId, p.userId);
  if (opts.inbox && (reader.desk === null || reader.stale)) return undefined;
  const at = await numbersAt(db, p.orgId, sets);
  if (!at) return undefined;
  return `W/"${createHash('sha256').update(JSON.stringify([sets, at, reader, p, parts])).digest('base64url').slice(0, 27)}"`;
}

/** Whether the caller holds the answer at `tag` already: its If-None-Match names it. */
export function holds(c: Context, tag: string | undefined): boolean {
  const asked = c.req.header('if-none-match');
  return tag !== undefined && asked !== undefined && asked.split(',').some((t) => t.trim() === tag);
}

/** The headers an answer with a version goes out with: the browser keeps it, and asks again every time. */
export const tagHeaders = (tag: string | undefined): Record<string, string> => (tag ? { 'cache-control': 'private, no-cache', etag: tag } : { 'cache-control': 'no-store' });
