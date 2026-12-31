/**
 * A workspace's journal (VAN-3083): one Markdown page a day, addressed by
 * its date. Each day keeps its own versions: who wrote it, through which
 * agent, from which surface, and when. A version's text sits in the page
 * store by its hash, so a rollback to an old text stores nothing new.
 *
 * A day's revision is the journal contract's: the first 12 hex digits of
 * the SHA-256 of its text, trimmed. A write names the revision it read; a
 * write against a day that moved since saves nothing and answers the day
 * as it stands. The check and the new head land in one statement, so two
 * writers racing on one day can never both win.
 */
import { askSites } from '../sites/linked.ts';
import { indexNames } from '../identity/index-names.ts';
import { passageNames } from '../identity/names-in.ts';
import { hiddenFrom } from '../identity/reach.ts';
import { sitesIn } from '../sites/named.ts';
import { createHash } from 'node:crypto';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { randomId, sha256Bytes } from '../crypto.ts';
import { assetKey } from '../documents/assets.ts';
import { HttpError, badRequest } from '../http.ts';
import { clockOf } from '../day.ts';
import { journalWriter, type JournalHome } from './writers.ts';
import { fireOf } from '../jobs/fire.ts';
import { closeNight } from '../jobs/nights.ts';
import { noteGoals } from './goal-notes.ts';
import { journalSaved } from '../jobs/fire.ts';
import { recordAct } from '../desk/acts.ts';

/** The journal's address words live beside the address parser; the store answers them too. */
export { JOURNAL, isDay, requireDay } from './day.ts';

/** The most bytes a day's page holds. */
export const JOURNAL_DAY_MAX = 256 * 1024;

/** The journal contract's revision of a page: the first 12 hex digits of the SHA-256 of its trimmed text. */
export function journalRevision(text: string): string {
  return createHash('sha256').update(text.trim(), 'utf8').digest('hex').slice(0, 12);
}

/** The revision of a day with no page. */
export const EMPTY_REVISION = journalRevision('');

/** One day in the outline: its size and revision. */
export interface DayLine {
  readonly day: string;
  readonly size: number;
  readonly revision: string;
  readonly updatedAt: Date;
}

/** One version of a day. */
export interface DayVersion {
  readonly id: string;
  readonly day: string;
  readonly size: number;
  readonly revision: string;
  readonly hash: string;
  /** The person who wrote it, by user id. */
  readonly authorUserId: string | null;
  /** Their name, as people read it. */
  readonly author: string | null;
  /** The agent it was written through; null for the person's own hand. */
  readonly agent: string | null;
  readonly surface: string;
  readonly message: string;
  /** The version a rollback put back. */
  readonly rollbackOf: string | null;
  readonly createdAt: Date;
}

/** A day as it stands: its text, its revision, and its head version when it has a page. */
export interface DayState {
  readonly day: string;
  readonly text: string;
  readonly revision: string;
  readonly head: DayVersion | undefined;
}

interface VersionRow {
  id: string;
  day: string;
  size: number;
  revision: string;
  hash: string;
  author_user_id: string | null;
  author: string | null;
  agent: string | null;
  surface: string;
  message: string;
  rollback_of: string | null;
  created_at: Date;
}

const VERSION_COLUMNS = `v.id, v.day, v.size, v.revision, v.hash, v.author_user_id, coalesce(u.display_name, u.email, u.subject) as author, v.agent, v.surface, v.message, v.rollback_of, v.created_at`;

const versionOf = (r: VersionRow): DayVersion => ({ id: r.id, day: r.day, size: Number(r.size), revision: r.revision, hash: r.hash, authorUserId: r.author_user_id, author: r.author, agent: r.agent, surface: r.surface, message: r.message, rollbackOf: r.rollback_of, createdAt: new Date(r.created_at) });

/** A range of days, both ends kept; either end may be open. */
export interface DayRange {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

/**
 * The days a workspace's journal has a page for, newest first, inside a
 * range of days. The search index and the outline both read days from here;
 * `dayText` reads one.
 */
export async function journalDays(ctx: AppContext, workspaceId: string, range: DayRange = {}, limit = 1000): Promise<DayLine[]> {
  const rows = await ctx.db.query<{ day: string; size: number; revision: string; updated_at: Date }>(
    `select day, size, revision, updated_at from journal_days
      where workspace_id = $1 and size > 0 and ($2::text is null or day >= $2) and ($3::text is null or day <= $3)
      order by day desc limit $4`,
    [workspaceId, range.from ?? null, range.to ?? null, limit],
  );
  return rows.map((r) => ({ day: r.day, size: Number(r.size), revision: r.revision, updatedAt: new Date(r.updated_at) }));
}

/** How many days a workspace's journal has a page for, inside a range. */
export async function countDays(ctx: AppContext, workspaceId: string, range: DayRange = {}): Promise<number> {
  const rows = await ctx.db.query<{ n: number }>('select count(*)::int as n from journal_days where workspace_id = $1 and size > 0 and ($2::text is null or day >= $2) and ($3::text is null or day <= $3)', [workspaceId, range.from ?? null, range.to ?? null]);
  return Number(rows[0]?.n ?? 0);
}

async function textOf(ctx: AppContext, orgId: string, hash: string): Promise<string> {
  const bytes = await ctx.blob.get(assetKey(orgId, hash));
  if (!bytes) throw new HttpError(500, `the text of a journal version is missing from the page store (${hash})`);
  return new TextDecoder().decode(bytes);
}

/** One day as it stands; a day with no page reads as empty, at the empty revision. */
export async function dayText(ctx: AppContext, ws: { readonly id: string; readonly org_id: string }, day: string): Promise<DayState> {
  const rows = await ctx.db.query<VersionRow>(`select ${VERSION_COLUMNS} from journal_days d join journal_versions v on v.id = d.head_version_id left join users u on u.id = v.author_user_id where d.workspace_id = $1 and d.day = $2`, [ws.id, day]);
  const head = rows[0] ? versionOf(rows[0]) : undefined;
  if (!head) return { day, text: '', revision: EMPTY_REVISION, head: undefined };
  return { day, text: await textOf(ctx, ws.org_id, head.hash), revision: head.revision, head };
}

/** A person's own journal on one day, read with its personal space in one statement: the space's slug and the day as it stands; absent for a person with no personal space. */
export async function personalDay(ctx: AppContext, orgId: string, userId: string, day: string): Promise<{ readonly slug: string; readonly state: DayState } | undefined> {
  const rows = await ctx.dbRead.query<{ slug: string; org_id: string; id: string | null } & Omit<VersionRow, 'id'>>(
    `select w.slug, w.org_id, ${VERSION_COLUMNS} from workspaces w
       left join journal_days d on d.workspace_id = w.id and d.day = $3
       left join journal_versions v on v.id = d.head_version_id
       left join users u on u.id = v.author_user_id
      where w.org_id = $1 and w.owner_user_id = $2 and w.kind = 'personal' limit 1`,
    [orgId, userId, day],
  );
  const r = rows[0];
  if (!r) return undefined;
  if (r.id === null) return { slug: r.slug, state: { day, text: '', revision: EMPTY_REVISION, head: undefined } };
  const head = versionOf({ ...r, id: r.id });
  return { slug: r.slug, state: { day, text: await textOf(ctx, r.org_id, head.hash), revision: head.revision, head } };
}

/** A day's versions, newest first. */
export async function dayVersions(ctx: AppContext, workspaceId: string, day: string, limit = 200): Promise<DayVersion[]> {
  const rows = await ctx.db.query<VersionRow>(`select ${VERSION_COLUMNS} from journal_versions v left join users u on u.id = v.author_user_id where v.workspace_id = $1 and v.day = $2 order by v.created_at desc, v.id desc limit $3`, [workspaceId, day, limit]);
  return rows.map(versionOf);
}

/** One version of a day, with its text. */
export async function dayVersion(ctx: AppContext, ws: { readonly id: string; readonly org_id: string }, day: string, id: string): Promise<{ version: DayVersion; text: string }> {
  const rows = await ctx.db.query<VersionRow>(`select ${VERSION_COLUMNS} from journal_versions v left join users u on u.id = v.author_user_id where v.workspace_id = $1 and v.day = $2 and v.id = $3`, [ws.id, day, id]);
  if (!rows[0]) throw new HttpError(404, `${id} is not a version of the journal day ${day}`);
  const version = versionOf(rows[0]);
  return { version, text: await textOf(ctx, ws.org_id, version.hash) };
}

export interface DayWrite {
  /** The revision the writer read; undefined only for a day with no page yet. */
  readonly revision: string | undefined;
  readonly surface: Surface;
  readonly message?: string | undefined;
  readonly rollbackOf?: string | undefined;
  /** The write is part of an act that says what it did itself, so it leaves no act of its own (VAN-5022). */
  readonly partOf?: true;
}

/** What a write did: saved a new version, found the text the same, or found the day moved and saved nothing. */
export type DayWritten = { readonly status: 'saved'; readonly state: DayState } | { readonly status: 'unchanged'; readonly state: DayState } | { readonly status: 'moved'; readonly state: DayState };

/** Refuses a page past the day's size, naming its size. */
export function checkDaySize(text: string): void {
  const size = Buffer.byteLength(text, 'utf8');
  if (size > JOURNAL_DAY_MAX) throw badRequest(`the day is ${size.toLocaleString('en-US')} bytes; a journal day holds up to ${JOURNAL_DAY_MAX.toLocaleString('en-US')} bytes (256 KB). Move part of it to an ops page`);
}

/**
 * Writes a day's whole text as a new version, when the revision it names
 * is the day's revision as it stands. A day with a page needs the revision;
 * one with none takes a write that names none or the empty revision.
 */
export async function writeDay(ctx: AppContext, p: Principal, ws: JournalHome, day: string, text: string, w: DayWrite): Promise<DayWritten> {
  const job = p.background?.kind === 'routine' ? (await fireOf(ctx.db, p))?.template : undefined;
  const { agent } = journalWriter(p, ws, job);
  checkDaySize(text);
  const now = await dayText(ctx, ws, day);
  const expected = w.revision ?? (now.head ? undefined : EMPTY_REVISION);
  if (expected === undefined) throw badRequest(`the journal day ${day} has a page at revision ${now.revision}; a write names the revision it read: read it first and write from that text`);
  if (expected !== now.revision) return { status: 'moved', state: now };
  const revision = journalRevision(text);
  if (now.head ? text === now.text : revision === EMPTY_REVISION) {
    if (!w.partOf) await closeNight(ctx.db, p, day);
    return { status: 'unchanged', state: now };
  }
  const data = new TextEncoder().encode(text);
  const hash = await sha256Bytes(data);
  await ctx.blob.put(assetKey(ws.org_id, hash), data, 'text/markdown');
  const id = randomId();
  const moved = await ctx.db.transaction(async (tx) => {
    await tx.query(
      `insert into journal_versions (id, org_id, workspace_id, day, hash, size, revision, author_user_id, agent, surface, message, rollback_of, parent_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [id, ws.org_id, ws.id, day, hash, data.byteLength, revision, p.userId, agent, w.surface, (w.message ?? '').slice(0, 500), w.rollbackOf ?? null, now.head?.id ?? null],
    );
    const landed = now.head
      ? await tx.query('update journal_days set head_version_id = $3, revision = $4, size = $5, updated_at = now() where workspace_id = $1 and day = $2 and head_version_id = $6 returning day', [ws.id, day, id, revision, data.byteLength, now.head.id])
      : await tx.query('insert into journal_days (workspace_id, day, org_id, head_version_id, revision, size) values ($1, $2, $3, $4, $5, $6) on conflict (workspace_id, day) do nothing returning day', [ws.id, day, ws.org_id, id, revision, data.byteLength]);
    if (landed.length) {
      await askSites(tx, ws.org_id, sitesIn(text));
      // A restricted area's days are named nowhere (VAN-2015).
      if (!hiddenFrom(ws)) await indexNames(tx, ws.org_id, { kind: 'day', id: `${ws.id}/${day}`, version: id }, passageNames(text));
      return false;
    }
    await tx.query('delete from journal_versions where id = $1', [id]);
    return true;
  });
  if (moved) return { status: 'moved', state: await dayText(ctx, ws, day) };
  // A day a job's run writes shows on its person's Desk (VAN-5022).
  if (!w.partOf) await closeNight(ctx.db, p, day);
  if (!w.partOf) await recordAct(ctx, ctx.db, p, { kind: 'made', title: `Journal, ${day}`, thing: `journal:${ws.id}/${day}`, workspaceId: ws.id });
  ctx.log.info('journal.write', { workspaceId: ws.id, day, version: id, bytes: data.byteLength, surface: w.surface, agent: agent ?? undefined, rollbackOf: w.rollbackOf });
  // The goals the day names hear of it, with a link back (VAN-3085); a goal that refuses never fails the day.
  await noteGoals(ctx, p, ws, day, text).catch((err: unknown) => ctx.log.warn('journal.goals.failed', { workspaceId: ws.id, day, error: (err as Error).message }));
  // A personal job that starts on its person's journal checks once the day is quiet (ORC-0062); a job that fails never fails the day.
  await journalSaved(ctx, ws.org_id, p.userId, day).catch((err: unknown) => ctx.log.warn('journal.jobs.failed', { workspaceId: ws.id, day, error: (err as Error).message }));
  return { status: 'saved', state: await dayText(ctx, ws, day) };
}

/** Puts an old version's text back as a new version; nothing is lost. */
export async function rollbackDay(ctx: AppContext, p: Principal, ws: JournalHome, day: string, versionId: string, w: { readonly revision: string; readonly surface: Surface }): Promise<DayWritten> {
  const { version, text } = await dayVersion(ctx, ws, day, versionId);
  return writeDay(ctx, p, ws, day, text, { revision: w.revision, surface: w.surface, message: `rolled back to ${version.id} of ${clockOf(version.createdAt)}`, rollbackOf: version.id });
}
