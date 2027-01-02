/**
 * What is new in a desk's Playbook (VAN-3223). Whoever changes it says so in
 * one line, which each person on the desk sees until they press Got it, and
 * whoever runs the desk sees who has. Only the newest line about a thing
 * counts, and nobody is told of what stood before they came.
 */
import type { Db } from '../../db/db.ts';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { randomId } from '../../crypto.ts';
import { badRequest } from '../../http.ts';
import { handsOf } from '../hand.ts';
import type { Place } from './decide.ts';

const DAY_MS = 86_400_000;
/** How long a line nobody read stays news. */
const NEW_DAYS = 60;
/** How far back whoever runs the desk sees who read what. */
const KNOWN_DAYS = 30;
const KNOWN_MAX = 4;

/** What changed, as the team is told of it. */
export interface Told {
  readonly line: string;
  /** It finishes "they changed it because". */
  readonly why?: string | undefined;
}

export interface News extends Told {
  readonly id: string;
  readonly workspaceId: string;
  /** What the Playbook said before. */
  readonly was?: string;
  readonly by: string;
  readonly at: string;
}

/** Whether anyone but the one who changes a Playbook works its desk. */
export const someoneToTell = async (db: Db, place: Pick<Place, 'id' | 'desk'>, me: string): Promise<boolean> => place.desk && (await handsOf(db, place.id)).some((h) => h.id !== me);

/** The line a change goes out with, asked for when it changes how the desk works and somebody else works it; nothing to tell otherwise. */
export async function toTell(ctx: AppContext, p: Principal, place: Place, changes: boolean, told: Told | 'said' | undefined): Promise<Told | undefined> {
  if (told === 'said') return undefined;
  if (!changes || !(await someoneToTell(ctx.db, place, p.userId))) return undefined;
  if (!told) throw badRequest('this changes how the desk works, so say what is new in one line, as new: each person on the desk reads it until they press Got it');
  return told;
}

/** Keeps a line in the change's own write. */
export const tell = (tx: Db, p: Principal, place: Place, about: string, was: string | undefined, told: Told): Promise<unknown> =>
  tx.query('insert into playbook_news (id, org_id, workspace_id, about, line, was, why, by) values ($1, $2, $3, $4, $5, $6, $7, $8)', [randomId(), p.orgId, place.id, about, told.line, was ?? null, told.why || null, p.userId]);

interface Row {
  readonly id: string;
  readonly workspace_id: string;
  readonly line: string;
  readonly was: string | null;
  readonly why: string | null;
  readonly by: string;
  readonly at: Date;
}

/** The newest line about each thing, in the desks `$1` names, no older than `$2`. */
const NEWEST = 'select distinct on (workspace_id, about) id, workspace_id, line, was, why, by, at from playbook_news where workspace_id = any($1::text[]) and at > $2 order by workspace_id, about, at desc, id desc';

/** What one person on these desks has not read yet, the oldest first. */
export async function unread(db: Db, userId: string, desks: readonly string[], now = Date.now()): Promise<readonly News[]> {
  if (!desks.length) return [];
  const rows = await db.query<Row>(
    `select n.* from (${NEWEST}) n
      where n.by <> $3 and not exists (select 1 from playbook_news_read r where r.news_id = n.id and r.user_id = $3)
        and n.at > (select min(greatest(d.created_at, m.created_at)) from desk_people d left join team_members m on d.subject_kind = 'team' and m.team_id = d.subject_id and m.user_id = $3
                     where d.workspace_id = n.workspace_id and (m.user_id is not null or d.subject_kind = 'user' and d.subject_id = $3))
      order by n.at, n.id`,
    [[...desks], new Date(now - NEW_DAYS * DAY_MS), userId],
  );
  return rows.map((r) => ({ id: r.id, workspaceId: r.workspace_id, line: r.line, ...(r.was ? { was: r.was } : {}), ...(r.why ? { why: r.why } : {}), by: r.by, at: new Date(r.at).toISOString() }));
}

/** Keeps that someone read these lines of a Playbook they may read. */
export const gotIt = (db: Db, userId: string, place: Pick<Place, 'id'>, ids: readonly string[]): Promise<unknown> =>
  db.query('insert into playbook_news_read (news_id, user_id) select id, $2 from playbook_news where workspace_id = $1 and id = any($3::text[]) on conflict do nothing', [place.id, userId, [...ids]]);

/** One line, and who on the desk has read it, by name. */
export interface Known {
  readonly line: string;
  readonly read: readonly string[];
  readonly not: readonly string[];
}

/** Who knows what is new on a desk, the newest first. */
export async function whoKnows(db: Db, deskId: string, now = Date.now()): Promise<readonly Known[]> {
  const [rows, hands] = await Promise.all([
    db.query<Pick<Row, 'line' | 'by' | 'at'> & { readonly readers: readonly string[] }>(`select n.line, n.by, n.at, array(select r.user_id from playbook_news_read r where r.news_id = n.id) as readers from (${NEWEST}) n order by n.at desc limit ${KNOWN_MAX}`, [[deskId], new Date(now - KNOWN_DAYS * DAY_MS)]),
    handsOf(db, deskId),
  ]);
  return rows.flatMap((r) => {
    const told = hands.filter((h) => h.id !== r.by && +h.since < +r.at);
    const names = (read: boolean): string[] => told.filter((h) => r.readers.includes(h.id) === read).map((h) => h.name.split(' ')[0]!);
    return told.length ? [{ line: r.line, read: names(true), not: names(false) }] : [];
  });
}
