/**
 * The token a notice of a request carries (VAN-3155 point 15), or a mail of
 * a note sent to someone outside it (point 10), which
 * Dispatch hands back with whatever its person answers. It names the
 * request, the person, and the notice, and the hub keeps only its hash. It
 * gives its holder nothing by itself: the door takes an answer only from a
 * sender Dispatch vouches for, who is that person or may write on the
 * request (`events/answers.ts`).
 */
import type { Config } from '../config.ts';
import { newToken, sha256 } from '../crypto.ts';
import { maybe, type Db } from '../db/db.ts';

/** What an answer to a notice is an answer to. */
export interface Replies {
  /** The request, by id. */
  readonly item: string;
  /** The question the notice asked. */
  readonly question?: string;
  /** The note the notice was about: an answer joins its thread, and `team` says only the team reads it. */
  readonly note?: { readonly id: number; readonly team: boolean };
  /** Its person was told because they watch the request, so the token ends when they stop. */
  readonly follows?: true;
}

/** Whether this hub takes answers and mail: Dispatch is there, and an admin named the client it signs its events in with. */
export const takesAnswers = (config: Pick<Config, 'DISPATCH_URL' | 'DISPATCH_CLIENT_ID'>): boolean => Boolean(config.DISPATCH_URL && config.DISPATCH_CLIENT_ID);

/** Makes the token of one stored notice. */
export async function mintReply(db: Db, notificationId: string, r: Replies): Promise<string> {
  const token = newToken('vry');
  await db.query('insert into reply_tokens (token_hash, item_id, notification_id, question_id, follows, note_id, note_team) values ($1, $2, $3, $4, $5, $6, $7)', [await sha256(token), r.item, notificationId, r.question ?? null, r.follows ?? false, r.note?.id ?? null, r.note?.team ?? false]);
  return token;
}

/** A mail of a note that someone outside its request was sent. */
export interface MailedNote {
  readonly mail: string;
  /** The request, by id. */
  readonly item: string;
  readonly address: string;
  /** The request still stands, in a space in service, so the thread takes an answer. */
  readonly open: boolean;
}

/** Makes the token of one mail of a note. */
export async function mintMailReply(db: Db, itemId: string, mail: string): Promise<string> {
  const token = newToken('vry');
  await db.query('insert into reply_tokens (token_hash, item_id, mail_id, note_team) values ($1, $2, $3, true)', [await sha256(token), itemId, mail]);
  return token;
}

/** The mail of a note a token answers; undefined for the token of a notice. */
export const mailedNote = async (db: Db, orgId: string, token: string): Promise<MailedNote | undefined> =>
  maybe<MailedNote>(db, 'select m.id as mail, m.item_id as item, m.address, exists (select 1 from items i join workspaces w on w.id = i.workspace_id and w.disabled_at is null where i.id = m.item_id) as open from reply_tokens r join note_mails m on m.id = r.mail_id where r.token_hash = $1 and m.org_id = $2', [await sha256(token), orgId]);

export interface ReplyToken {
  readonly item_id: string;
  readonly user_id: string;
  readonly question_id: string | null;
  readonly follows: boolean;
  readonly note_id: number | null;
  readonly note_team: boolean;
}

/** What a token names; undefined for one this organization never made, or whose request is gone. */
export const replyToken = async (db: Db, orgId: string, token: string): Promise<ReplyToken | undefined> =>
  maybe<ReplyToken>(db, 'select r.item_id, n.user_id, r.question_id, r.follows, r.note_id, r.note_team from reply_tokens r join notifications n on n.id = r.notification_id where r.token_hash = $1 and n.org_id = $2 and n.user_id is not null', [await sha256(token), orgId]);
