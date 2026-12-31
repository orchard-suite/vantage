/**
 * Who follows a place that holds notes and is no work item (VAN-5017): a
 * record's owner and the one who wrote it, or everyone who wrote a version
 * of a document, with everyone who wrote a note there. Only those who may
 * still read it.
 */
import type { Db } from './db/db.ts';
import type { CommentSubject } from './comments.ts';

const RECORD = `select d.created_by as id from decisions d where d.id = $1
  union select u.id from decisions d join users u on u.org_id = d.org_id
    and lower(u.email) = lower(trim(case when d.status = 'accepted' and d.promotion is not null then d.promotion ->> 'owner' else d.owner end)) where d.id = $1
  union select author_user_id from comments where decision_id = $1`;
const DOCUMENT = `select credit_user_id as id from versions where document_id = $1
  union select author_user_id from comments where document_id = $1`;

/** The followers of the subject among its `readers`, by user id. */
export async function followersOf(db: Db, subject: CommentSubject, readers: ReadonlySet<string>): Promise<string[]> {
  const rows = await db.query<{ id: string | null }>(subject.kind === 'record' ? RECORD : DOCUMENT, [subject.id]);
  return rows.flatMap((r) => (r.id !== null && readers.has(r.id) ? [r.id] : []));
}

/** Everyone who wrote in the thread `root` began, by user id. */
export async function threadPeople(db: Db, root: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>('select distinct author_user_id as id from comments where (id = $1 or reply_to = $1) and author_user_id is not null', [root]);
  return rows.map((r) => r.id);
}
