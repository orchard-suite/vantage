/**
 * A person's comments on parts of a page (VAN-5068), kept on the hub and
 * read only by their person: every query here is bounded by the person's
 * own id. A draft is saved as it is written. Send seals a page's drafts into
 * one numbered batch; Sprout then writes each comment's result.
 */
import { randomId } from '../crypto.ts';
import { maybe, type Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { COMMENTS_PER_BATCH, type CommentDraft, type CommentPicture, type DraftPage, type OfferedWork, type Result, type PageComment, type PartAnchor, type SentBatch, type SentComment } from './contract.ts';

/** Where a person's comment pictures are kept: every key under it is theirs. */
export const pictureKey = (userId: string, id: string): string => `comments/${userId}/${id}`;

export interface Who {
  readonly orgId: string;
  readonly userId: string;
}

interface CommentRow {
  readonly id: string;
  readonly page: string;
  readonly title: string;
  readonly address: string | null;
  readonly anchor: PartAnchor;
  readonly body: string;
  readonly pictures: readonly CommentPicture[];
  readonly batch_id: string | null;
  readonly n: number | null;
  readonly result: Result | null;
  readonly answer: string | null;
  readonly offers: readonly OfferedWork[] | null;
  readonly rule: boolean;
  readonly created_at: Date;
  readonly updated_at: Date;
}

interface BatchRow {
  readonly id: string;
  readonly page: string;
  readonly title: string;
  readonly note: string | null;
  readonly conversation_id: string | null;
  readonly sent_at: Date;
}

const COLUMNS = 'id, page, title, address, anchor, body, pictures, batch_id, n, result, answer, offers, rule, created_at, updated_at';
/** How long a sent batch's results stay drawn on its page. */
const SENT_SHOWN_DAYS = 14;
const SENT_SHOWN = 3;
/** The most batches a page draws, those with work still under way among them. */
const SENT_MOST = 20;
const BATCH_COLUMNS = 'id, page, title, note, conversation_id, sent_at';

function comment(r: CommentRow): PageComment {
  return { id: r.id, page: r.page, title: r.title, ...(r.address ? { address: r.address } : {}), anchor: r.anchor, body: r.body, pictures: r.pictures, ...(r.rule ? { rule: true as const } : {}), createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString() };
}

function sent(r: CommentRow): SentComment {
  return { ...comment(r), n: r.n ?? 0, result: r.result ?? 'open', ...(r.answer ? { answer: r.answer } : {}), ...(r.offers?.length ? { offers: r.offers } : {}) };
}

function batch(b: BatchRow, rows: readonly CommentRow[]): SentBatch {
  return { id: b.id, page: b.page, title: b.title, ...(b.note ? { note: b.note } : {}), ...(b.conversation_id ? { conversationId: b.conversation_id } : {}), sentAt: b.sent_at.toISOString(), comments: rows.filter((r) => r.batch_id === b.id).map(sent) };
}

/** The drafts a person holds on a page, oldest first. */
export async function draftsOn(db: Db, userId: string, page: string): Promise<PageComment[]> {
  const rows = await db.query<CommentRow>(`select ${COLUMNS} from page_comments where user_id = $1 and page = $2 and batch_id is null order by created_at, id`, [userId, page]);
  return rows.map(comment);
}

/** The batches a person sent from a page lately, and any older one whose work is not over, newest first, with what came of each comment. */
export async function sentOn(db: Db, userId: string, page: string): Promise<SentBatch[]> {
  const batches = await db.query<BatchRow>(
    `select ${BATCH_COLUMNS} from (select b.*, row_number() over (order by b.sent_at desc) as nth from comment_batches b where b.user_id = $1 and b.page = $2) b
      where (nth <= $4 and sent_at > now() - make_interval(days => $3))
         or exists (select 1 from page_comments c left join comment_items ci on ci.comment_id = c.id left join items i on i.id = ci.item_id
                     where c.batch_id = b.id and (c.offers is not null or i.class not in ('done', 'parked')))
      order by sent_at desc limit $5`,
    [userId, page, SENT_SHOWN_DAYS, SENT_SHOWN, SENT_MOST],
  );
  if (!batches.length) return [];
  const rows = await db.query<CommentRow>(`select ${COLUMNS} from page_comments where batch_id = any($1::text[]) order by n`, [batches.map((b) => b.id)]);
  return batches.map((b) => batch(b, rows));
}

/** One batch a person sent, or nothing when it is not theirs. */
export async function batchOf(db: Db, userId: string, id: string): Promise<SentBatch | undefined> {
  const b = await maybe<BatchRow>(db, `select ${BATCH_COLUMNS} from comment_batches where user_id = $1 and id = $2`, [userId, id]);
  if (!b) return undefined;
  return batch(b, await db.query<CommentRow>(`select ${COLUMNS} from page_comments where batch_id = $1 order by n`, [b.id]));
}

/** A person's batches, newest first, for the address `comments`. */
export async function batchesOf(db: Db, userId: string, limit: number): Promise<{ readonly id: string; readonly title: string; readonly page: string; readonly sentAt: string; readonly open: number; readonly count: number }[]> {
  const rows = await db.query<BatchRow & { open: number; count: number }>(
    `select b.id, b.page, b.title, b.note, b.conversation_id, b.sent_at, count(c.id)::int as count, count(c.id) filter (where c.result = 'open')::int as open
       from comment_batches b left join page_comments c on c.batch_id = b.id
      where b.user_id = $1 group by b.id order by b.sent_at desc limit $2`,
    [userId, limit],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, page: r.page, sentAt: r.sent_at.toISOString(), open: r.open, count: r.count }));
}

/** Every page where a person holds drafts, latest first. */
export async function draftPages(db: Db, userId: string): Promise<DraftPage[]> {
  const rows = await db.query<{ page: string; title: string; count: number; updated_at: Date }>(
    `select page, (array_agg(title order by updated_at desc))[1] as title, count(*)::int as count, max(updated_at) as updated_at
       from page_comments where user_id = $1 and batch_id is null group by page order by max(updated_at) desc limit 100`,
    [userId],
  );
  return rows.map((r) => ({ page: r.page, title: r.title, count: r.count, updatedAt: r.updated_at.toISOString() }));
}

/** Saves a draft as the person wrote it, made or changed: a comment already sent, or another person's id, is refused. */
export async function saveDraft(db: Db, who: Who, id: string, d: CommentDraft): Promise<PageComment> {
  return db.transaction(async (tx) => {
    const held = await maybe<{ user_id: string; batch_id: string | null }>(tx, 'select user_id, batch_id from page_comments where id = $1 for update', [id]);
    if (held && (held.user_id !== who.userId || held.batch_id !== null)) throw new HttpError(409, 'that comment is already sent; leave a new one');
    if (!held) {
      const n = await maybe<{ n: number }>(tx, 'select count(*)::int as n from page_comments where user_id = $1 and page = $2 and batch_id is null', [who.userId, d.page]);
      if ((n?.n ?? 0) >= COMMENTS_PER_BATCH) throw new HttpError(409, `a page holds up to ${COMMENTS_PER_BATCH} comments at once; send these first`);
    }
    const r = await maybe<CommentRow>(
      tx,
      `insert into page_comments (id, org_id, user_id, page, title, address, anchor, body, pictures, rule) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (id) do update set title = excluded.title, address = excluded.address, anchor = excluded.anchor, body = excluded.body, pictures = excluded.pictures, rule = excluded.rule, updated_at = now()
       returning ${COLUMNS}`,
      [id, who.orgId, who.userId, d.page, d.title, d.address ?? null, JSON.stringify(d.anchor), d.body, JSON.stringify(d.pictures), d.rule === true],
    );
    return comment(r!);
  });
}

/** One of the person's comments, sent or not. */
export async function commentById(db: Db, userId: string, id: string): Promise<PageComment | undefined> {
  const r = await maybe<CommentRow>(db, `select ${COLUMNS} from page_comments where user_id = $1 and id = $2`, [userId, id]);
  return r ? comment(r) : undefined;
}

/** Removes a draft; answers the pictures it held, or nothing when there was no such draft. */
export async function dropDraft(db: Db, userId: string, id: string): Promise<readonly CommentPicture[] | undefined> {
  const r = await maybe<{ pictures: CommentPicture[] }>(db, 'delete from page_comments where user_id = $1 and id = $2 and batch_id is null returning pictures', [userId, id]);
  return r?.pictures;
}

/** Whether any comment the person holds, sent or not, still names a picture. */
export async function pictureHeld(db: Db, userId: string, pictureId: string): Promise<boolean> {
  const r = await maybe<{ held: boolean }>(db, `select exists (select 1 from page_comments where user_id = $1 and pictures @> $2::jsonb) as held`, [userId, JSON.stringify([{ id: pictureId }])]);
  return r?.held === true;
}

/** Seals a page's drafts into one batch for a conversation, numbered in the order written; nothing when the page holds none. */
export async function sealBatch(db: Db, who: Who, page: string, conversationId: string, note: string | undefined): Promise<SentBatch | undefined> {
  return db.transaction(async (tx) => {
    const drafts = await tx.query<CommentRow>(`select ${COLUMNS} from page_comments where user_id = $1 and page = $2 and batch_id is null order by created_at, id for update`, [who.userId, page]);
    if (!drafts.length) return undefined;
    const id = `cb_${randomId(12)}`;
    const title = drafts.at(-1)!.title;
    const b = await maybe<BatchRow>(tx, 'insert into comment_batches (id, org_id, user_id, page, title, note, conversation_id) values ($1, $2, $3, $4, $5, $6, $7) returning id, page, title, note, conversation_id, sent_at', [id, who.orgId, who.userId, page, title, note ?? null, conversationId]);
    const rows = await tx.query<CommentRow>(
      `update page_comments c set batch_id = $1, n = o.n, result = 'open', updated_at = now()
         from unnest($2::text[]) with ordinality as o(id, n) where c.id = o.id returning ${COLUMNS.split(', ').map((x) => `c.${x}`).join(', ')}`,
      [id, drafts.map((d) => d.id)],
    );
    return batch(b!, [...rows].sort((x, y) => (x.n ?? 0) - (y.n ?? 0)));
  });
}

/** Keeps a comment as a rule once: `keep` writes the record and answers its id, while a second send of the same comment waits here and finds it kept. */
export async function keepOnce(db: Db, commentId: string, keep: (tx: Db) => Promise<string>): Promise<void> {
  await db.transaction(async (tx) => {
    const held = await maybe<{ record_id: string | null }>(tx, 'select record_id from page_comments where id = $1 for update', [commentId]);
    if (held && !held.record_id) await tx.query('update page_comments set record_id = $2 where id = $1', [commentId, await keep(tx)]);
  });
}

/** What a comment of a review became, in words, and the item when it became one. */
export interface MadeOfComment {
  readonly comment: string;
  readonly itemId?: string;
  readonly answer: string;
}

/** Seals the comments of a page that became something into one batch that went to no conversation, each with what it became. */
export async function sealMade(db: Db, who: Who, page: string, made: readonly MadeOfComment[]): Promise<void> {
  if (!made.length) return;
  await db.transaction(async (tx) => {
    const drafts = await tx.query<{ id: string; title: string }>('select id, title from page_comments where user_id = $1 and page = $2 and batch_id is null and id = any($3::text[]) order by created_at, id for update', [who.userId, page, made.map((m) => m.comment)]);
    if (!drafts.length) return;
    const id = `cb_${randomId(12)}`;
    await tx.query('insert into comment_batches (id, org_id, user_id, page, title) values ($1, $2, $3, $4, $5)', [id, who.orgId, who.userId, page, drafts.at(-1)!.title]);
    await tx.query(
      `update page_comments c set batch_id = $1, n = o.n, result = 'changed', item_id = o.item, answer = o.answer, updated_at = now()
         from unnest($2::text[], $3::text[], $4::text[]) with ordinality as o(id, item, answer, n) where c.id = o.id and c.batch_id is null`,
      [id, made.map((m) => m.comment), made.map((m) => m.itemId ?? null), made.map((m) => m.answer)],
    );
  });
}

/** Sets what came of some comments of a batch; each names its number. */
export async function setResults(db: Db, userId: string, batchId: string, results: readonly { readonly n: number; readonly result: Result; readonly answer: string | undefined }[]): Promise<void> {
  if (!results.length) return;
  await db.query(
    `update page_comments c set result = o.result, answer = nullif(o.answer, ''), updated_at = now()
       from unnest($3::int[], $4::text[], $5::text[]) as o(n, result, answer)
      where c.batch_id = $2 and c.user_id = $1 and c.n = o.n`,
    [userId, batchId, results.map((o) => o.n), results.map((o) => o.result), results.map((o) => o.answer ?? '')],
  );
}

/** The batch that holds a comment its person sent, or nothing when it is not theirs. */
export async function commentOf(db: Db, userId: string, commentId: string): Promise<SentBatch | undefined> {
  const r = await maybe<{ batch_id: string | null }>(db, 'select batch_id from page_comments where user_id = $1 and id = $2', [userId, commentId]);
  return r?.batch_id ? batchOf(db, userId, r.batch_id) : undefined;
}

/** Keeps the work a comment's answer needs, until its person starts it or puts the offer away. */
export async function offerWork(db: Db, userId: string, commentId: string, offers: readonly OfferedWork[]): Promise<void> {
  await db.query('update page_comments set offers = $3, updated_at = now() where user_id = $1 and id = $2', [userId, commentId, JSON.stringify(offers)]);
}

/** Lets a comment's offer go: started, it says so; put away, its answer stands. */
export async function settleOffer(db: Db, userId: string, commentId: string, started: string | undefined): Promise<void> {
  await db.query(`update page_comments set offers = null, result = case when $3::text is null then 'answered' else 'open' end, answer = coalesce($3, answer), updated_at = now() where user_id = $1 and id = $2`, [userId, commentId, started ?? null]);
}

/** Ties an item to the comment it was filed for, after those tied already; one tied twice is one. */
export async function tieItem(db: Db, who: Who, commentId: string, key: string): Promise<void> {
  await db.query(
    `insert into comment_items (comment_id, item_id, n)
       select c.id, i.id, (select coalesce(max(n), 0) + 1 from comment_items where comment_id = c.id) from page_comments c join items i on i.org_id = $1 and i.key = $4
        where c.user_id = $2 and c.id = $3
     on conflict (comment_id, item_id) do nothing`,
    [who.orgId, who.userId, commentId, key],
  );
}

/** One item tied to a comment; its key is null once the item is discarded. */
export interface TiedRow {
  readonly comment: string;
  readonly id: string;
  readonly key: string | null;
  readonly title: string | null;
  readonly class: string | null;
  readonly space: string | null;
}

/** The items tied to some comments, each comment's in the order they were filed. */
export async function tiedTo(db: Db, commentIds: readonly string[]): Promise<TiedRow[]> {
  if (!commentIds.length) return [];
  return db.query<TiedRow>(
    `select ci.comment_id as comment, ci.item_id as id, i.key, i.title, i.class, w.slug as space
       from comment_items ci left join items i on i.id = ci.item_id left join workspaces w on w.id = i.workspace_id where ci.comment_id = any($1::text[]) order by ci.n`,
    [[...commentIds]],
  );
}

/** The comment an item was filed for, by its batch and its number; only its own person finds it. */
export async function cameFrom(db: Db, userId: string, itemId: string): Promise<{ readonly batch: SentBatch; readonly n: number } | undefined> {
  const r = await maybe<{ batch_id: string; n: number }>(db, 'select c.batch_id, c.n from comment_items ci join page_comments c on c.id = ci.comment_id where ci.item_id = $2 and c.user_id = $1 order by ci.created_at limit 1', [userId, itemId]);
  const batch = r ? await batchOf(db, userId, r.batch_id) : undefined;
  return batch && { batch, n: r!.n };
}
