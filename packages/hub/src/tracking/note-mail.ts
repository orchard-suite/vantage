/**
 * A note for the team that goes by mail to named people outside its request
 * (VAN-3155 point 10), such as a vendor or another team. Each address gets
 * a mail of its own, with the request's title, the note's words, and who
 * wrote them, and nothing else of the request: no key, no link, no other
 * note. What they send back joins the note's thread by the mail's token
 * (`events/answers.ts`), and stays with the team. So a person who was sent
 * a note reads and answers that thread alone, and never needs an account.
 *
 * The write keeps each mail beside the event that names it, and a job sends
 * it, so a Dispatch that is away for a minute loses none. One that was not
 * taken says so on the page and to whoever wrote it.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { normalAddress } from '../auth/address.ts';
import { holdersOf } from '../auth/people.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { MENTION_TOKEN } from '../comments.ts';
import { renderMentions } from '../mentions.ts';
import { postEvent } from '../notify/notify.ts';
import { noticeReach, withinReach } from '../notify/reach.ts';
import { mintMailReply, takesAnswers, type MailedNote } from '../notify/reply-token.ts';
import { enqueue, type JobLog, type JobRow } from '../worker/jobs.ts';
import { requireAuthor, type Found } from './access.ts';
import { isAsker } from './asker-shape.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import type { SentTo } from './note-events.ts';
import { UNRETRACTED } from './note-sql.ts';
import { standsFor } from './note-thread.ts';
import { sendNotices } from './notify-items.ts';
import { isRequest } from './risk.ts';
import { spaceByMail, spaceMail } from './space-mail.ts';
import { commit, type WriteAnswer } from './write.ts';

/** The most people one note goes to by mail. */
export const SEND_MAX = 10;
/** The longest words Dispatch takes in one mail, in bytes. */
const MAIL_BYTES = 4000;

/** Whether someone is there themselves, and no agent, script, rule, or app acts for them. */
const inPerson = (p: Principal): boolean => !isAgent(p) && !p.module && !p.rule && p.token?.kind !== 'automation';

/** Whether a reader of a request may send its notes to people outside it: whoever writes it, on a hub whose mail is answered. */
export function maySendNotes(ctx: Pick<AppContext, 'config'>, f: Found): boolean {
  if (!isRequest(f.kind.definition) || f.publicly || !takesAnswers(ctx.config)) return false;
  try {
    requireAuthor(f);
    return true;
  } catch {
    return false;
  }
}

/** A note's words as someone with no account reads them: each person it names by their name. */
async function plainWords(db: Db, orgId: string, text: string): Promise<string> {
  const ids = [...new Set([...text.matchAll(MENTION_TOKEN)].map((m) => m[1]!))];
  if (!ids.length) return text;
  const rows = await db.query<{ id: string; name: string }>("select id, coalesce(nullif(display_name, ''), split_part(email, '@', 1), 'someone') as name from users where org_id = $1 and id = any($2::text[])", [orgId, ids]);
  const names = new Map(rows.map((r) => [r.id, r.name]));
  return renderMentions(text, new Map(ids.map((id) => [id, names.get(id) ?? 'someone'])));
}

/** The addresses a note goes to, each once, or why it may not go: `asked` names each by address, or a person by their id. */
export async function addressesFor(ctx: AppContext, p: Principal, f: Found, asked: readonly string[], text: string): Promise<string[]> {
  const { key } = f.item;
  if (!isRequest(f.kind.definition)) throw badRequest(`only a note on a request is sent by mail, and ${key} is none`);
  if (f.publicly) throw forbidden(`you read ${key} as one who asked for it or follows it; only its team sends a note to people outside it`);
  requireAuthor(f);
  if (!takesAnswers(ctx.config)) throw new HttpError(409, 'this hub takes no answers by mail, so it sends no note to people outside a request; an admin connects Dispatch first');
  const ids = asked.filter((a) => !normalAddress(a));
  const people = ids.length ? new Map((await ctx.db.query<{ id: string; email: string | null }>('select id, email from users where org_id = $1 and id = any($2::text[])', [p.orgId, ids])).map((u) => [u.id, normalAddress(u.email)])) : new Map<string, undefined>();
  const to = [...new Set(asked.map((a) => {
    const address = normalAddress(a) ?? people.get(a);
    if (!address || address.length > 254 || !z.string().email().safeParse(address).success) throw badRequest(`${a} is no email address; name each person the note goes to by theirs, such as lee@example.com`);
    return address;
  }))];
  if (to.length > SEND_MAX) throw badRequest(`a note goes to at most ${SEND_MAX} people by mail, and this names ${to.length}`);
  const held = await holdersOf(ctx.db, p.orgId, to);
  const away = to.find((a) => held.get(a)?.disabled);
  if (away) throw badRequest(`${away} has left, so no mail goes to them`);
  const asker = to.find((a) => isAsker(f.item, held.get(a)?.userId));
  if (asker) throw badRequest(`${asker} asked for ${key}, and no note for the team goes to its asker; write them a public note`);
  const unknown = to.find((a) => !held.has(a) || held.get(a)!.pending);
  if (unknown && !inPerson(p)) throw forbidden(`${unknown} has never signed in here, and only a person sends a note to someone outside the hub; leave it as a note for the team, and a person sends it by email from ${key}'s page`);
  for (const a of to) {
    const space = await spaceByMail(ctx.db, p.orgId, a);
    if (space) throw badRequest(`${a} is where ${space.name} takes requests, so a note sent there would file one; name a person`);
  }
  const reach = await noticeReach(ctx.db, p.orgId);
  const within = new Set(await withinReach(ctx.db, p.orgId, reach, to));
  const beyond = to.find((a) => !within.has(a));
  if (beyond) throw new HttpError(409, `an admin limits who this hub writes to, and ${beyond} is not on that list`);
  const bytes = new TextEncoder().encode(await plainWords(ctx.db, p.orgId, text)).length;
  if (bytes > MAIL_BYTES) throw badRequest(`a note sent by mail is at most ${MAIL_BYTES} bytes, about ${MAIL_BYTES} letters, and this is ${bytes}; say it shorter`);
  return to;
}

/** Keeps a mail for each address, to go once the write that holds the note lands. */
export async function keepMails(tx: Db, orgId: string, itemId: string, to: readonly string[]): Promise<SentTo[]> {
  const out: SentTo[] = [];
  for (const address of to) {
    const mail = randomId();
    await tx.query('insert into note_mails (id, org_id, item_id, address) values ($1, $2, $3, $4)', [mail, orgId, itemId, address]);
    await enqueue(tx, { orgId, kind: 'note-mail', payload: { mail } });
    out.push({ mail, to: address });
  }
  return out;
}

export type MailState = 'waiting' | 'sent' | 'failed';

/** Where each mail stands, by its id. */
export async function mailStates(db: Db, mails: readonly string[]): Promise<ReadonlyMap<string, MailState>> {
  if (!mails.length) return new Map();
  return new Map((await db.query<{ id: string; state: MailState }>('select id, state from note_mails where id = any($1::text[])', [mails])).map((m) => [m.id, m.state]));
}

interface NoteRow {
  readonly position: string;
  readonly actor_id: string | null;
  readonly text: string;
  readonly re: string | null;
  readonly stands: boolean;
}

/** The note a mail carried. */
const noteOf = (db: Db, itemId: string, mail: string): Promise<NoteRow | undefined> =>
  maybe<NoteRow>(db, `select e.position, e.actor_id, e.data ->> 'text' as text, e.data ->> 're' as re, ${UNRETRACTED('e')} as stands from item_events e where e.item_id = $1 and e.type = 'noted' and e.data -> 'sent' @> $2::jsonb`, [itemId, JSON.stringify([{ mail }])]);

/** Sends one mail of a note. Dispatch keeps a mail by its key, so one sent again goes once. */
export async function mailNote(ctx: AppContext, job: Pick<JobRow, 'org_id' | 'payload' | 'attempts' | 'max_attempts'>, jlog: JobLog): Promise<void> {
  const mail = String(job.payload['mail']);
  const m = await maybe<{ item_id: string; address: string; key: string; title: string; workspace_id: string }>(ctx.db, "select m.item_id, m.address, i.key, i.title, i.workspace_id from note_mails m join items i on i.id = m.item_id where m.id = $1 and m.org_id = $2 and m.state = 'waiting'", [mail, job.org_id]);
  const note = m && (await noteOf(ctx.db, m.item_id, mail));
  if (!m || !note) return jlog.add('info', 'nothing to send', { mail });
  const end = async (state: MailState, detail: string): Promise<void> => {
    await ctx.db.query('update note_mails set state = $2, detail = $3 where id = $1', [mail, state, detail.slice(0, 300)]);
    jlog.add(state === 'failed' ? 'warn' : 'info', `mail ${state}`, { mail, detail });
    ctx.log.info('item.note.mail', { itemId: m.item_id, mail, state, detail });
  };
  if (!note.stands) return end('failed', 'the note was taken back first');
  const from = note.actor_id ? (await maybe<{ name: string }>(ctx.db, "select coalesce(nullif(display_name, ''), email) as name from users where id = $1", [note.actor_id]))?.name : undefined;
  const refused = await sent(ctx, mail, m, await plainWords(ctx.db, job.org_id, note.text), from);
  if (!refused) return end('sent', 'taken');
  if (!refused.final && job.attempts < job.max_attempts) throw new Error(refused.why);
  await end('failed', refused.why);
  if (note.actor_id) await sendNotices(ctx, { orgId: job.org_id, workspaceId: m.workspace_id, key: m.key }, [{ kind: 'note', to: [note.actor_id], title: `Your note on ${m.key} did not reach ${m.address}`, text: 'The email was not sent. Check the address, then send the note again.', note: Number(note.position), audience: 'team', once: `note-mail:${mail}` }]);
}

/** Hands a mail to Dispatch; undefined when it was taken, else why it was not, and whether trying again would change that. */
async function sent(ctx: AppContext, mail: string, m: { readonly item_id: string; readonly workspace_id: string; readonly address: string; readonly title: string }, text: string, from: string | undefined): Promise<{ readonly why: string; readonly final: boolean } | undefined> {
  try {
    const token = await mintMailReply(ctx.db, m.item_id, mail);
    const address = await spaceMail(ctx, m.workspace_id);
    const res = await postEvent(ctx, { kind: 'vantage.request_note', key: mail, title: m.title, text, ...(from ? { facts: [{ name: 'From', value: from }] } : {}), to: [{ person: m.address }], reply: { token, ...(address ? { address } : {}) } });
    const answer = (await res.json().catch(() => ({}))) as { readonly messages?: number; readonly repeat?: boolean; readonly error?: string };
    if (!res.ok) return { why: `${res.status} ${answer.error ?? ''}`.trim(), final: res.status === 400 || res.status === 422 };
    return answer.messages === 0 && !answer.repeat ? { why: 'Dispatch sends them no mail', final: true } : undefined;
  } catch (err) {
    return { why: (err as Error).message, final: false };
  }
}

/** What someone sent back to a mail of a note: a note for the team in its thread, whoever they are. It is their own where the hub knows them, else the app's that carried it, and it names the address it came from. */
export async function noteFromMail(ctx: AppContext, writer: Principal, m: MailedNote, from: string, text: string, key: string): Promise<WriteAnswer> {
  const row = await maybe<{ kind_id: string }>(ctx.db, 'select kind_id from item_rows where id = $1', [m.item]);
  const kind = (row && (await kindById(ctx.db, row.kind_id)))!;
  const members = await membersOf(ctx.db, writer.orgId, kind.definition);
  return commit({ ctx, p: writer, key, plain: true }, m.item, async (tx, before) => {
    const note = (await noteOf(tx, m.item, m.mail))!;
    const root = Number(note.re ?? note.position);
    return { events: [{ id: m.item, data: { type: 'noted', text, outside: from, re: (await standsFor(tx, m.item, root)) ?? root } }], line: `noted on ${before!.key}`, key: before!.key, named: (x) => namedBy(kind.definition, x, members) };
  });
}
