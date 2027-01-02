/**
 * What people send back, as Dispatch hands it to the event door (VAN-3155
 * points 9 and 15): an answer to a notice, by mail or in chat, and mail to
 * a space's address. Dispatch reads the mailbox, drops what a machine sent,
 * takes the quoted text off, and says whether the service that carried it
 * vouched for the sender. What it may do is decided here.
 *
 * An answer lands on the request its token names, as its sender's public
 * note, or as their answer when the notice asked a question. One to a
 * notice of a note joins that note's talk, and stays with the team where
 * the note was the team's. It is taken from the person the notice told and
 * from whoever may write on the request themselves, and it never moves one: an approver's yes and a start are
 * pressed, never said in a mail, so words on those are a note too.
 *
 * An answer to a note the team sent by mail to someone outside the request
 * (point 10) joins that note's thread, for the team alone. It is taken from
 * the address the note went to and from nobody else, and its sender need
 * hold no account here: it gives them none, and reads them nothing.
 *
 * Mail to a space's address is a request of its sender's, filed as they
 * would file it. One who may not file there is told whom to ask. Mail that
 * answers a mail a request holds is a public note on that request instead,
 * whoever on the thread sent it: it files nothing, and lets them read nothing.
 *
 * A space may name a list in the catalog whose contacts write to it (VAN-3163
 * points 1 and 2). Mail from one of them is a request of theirs, about the
 * thing of the list they belong to. Mail from anyone else outside waits for
 * the team (held-mail.ts), and so does mail the catalog gave no answer for;
 * its sender is told nothing.
 *
 * A sender the hub has not met is let in when the organization's catalog
 * lists them (people/listed.ts). A sender nobody vouched for, and one neither
 * knows, gets no answer: a reply to a made-up address would be mail to a
 * stranger. Everything taken, held, and dropped is counted, by why.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { normalAddress, type PersonAddress } from '../auth/address.ts';
import { listedLanes, listingOf, NoAnswer, type ListedLane, type Listing } from '../catalog/lane-list.ts';
import { sha256 } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { filesInto, whomToAsk, type Space } from '../filers.ts';
import { badRequest, HttpError } from '../http.ts';
import { personPrincipal } from '../models/desk.ts';
import { notifyPerson } from '../notify/notify.ts';
import { mailedNote, replyToken, type MailedNote } from '../notify/reply-token.ts';
import { holdersOf, outsidePerson } from '../auth/people.ts';
import { holderOrListed } from '../people/listed.ts';
import { findReadableById, requireAuthorOrAsker, type Found } from '../tracking/access.ts';
import { askersWords } from '../tracking/audience-rule.ts';
import { noteOn } from '../tracking/attach-write.ts';
import { isSolvedAsk, NOT_SOLVED, SOLVED } from '../tracking/hub-questions.ts';
import { jobKindOf } from '../tracking/kinds.ts';
import { spaceLanes } from '../tracking/lanes.ts';
import { UNRETRACTED } from '../tracking/note-sql.ts';
import { itemOfMail, keepMail, mailTitle, noteFromThread } from '../tracking/mail-thread.ts';
import { noteFromMail } from '../tracking/note-mail.ts';
import { note } from '../tracking/note-write.ts';
import { answerQuestion, mayAnswer } from '../tracking/questions.ts';
import { spaceByMail } from '../tracking/space-mail.ts';
import { NOTE_MAX } from '../tracking/state.ts';
import type { ThingRef } from '../tracking/thing-ref.ts';
import { put, type WriteAnswer } from '../tracking/write.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { holdMail, keepLane, type HeldWhy } from './held-store.ts';
import { holdAnswered, holdFiles, SENT_FILE_MAX, type OnNote } from './sent-files.ts';
import { sweeper, type Cut, type Sweeper } from './swept.ts';

/** An answer to a notice the hub sent. */
export const REPLY_EVENT = 'dispatch.reply.received';
/** Mail to an address one of the hub's spaces names. */
export const MAIL_EVENT = 'dispatch.mail.received';

/** A file as Dispatch names it: its bytes are read from Dispatch, at this path and nowhere else. */
const File = z.object({ name: z.string().max(500), type: z.string().max(200), size: z.number().int().nonnegative(), sha256: z.string().regex(/^[0-9a-f]{64}$/i), path: z.string().regex(/^\/v1\/answers\/[\w-]+\/files\/\d+$/).max(300), /** A picture the mail quotes, and so not new. */ quoted: z.boolean().optional() });
export type AnsweredFile = z.infer<typeof File>;

const Sent = { medium: z.string().max(40), from: z.string().max(320), vouched: z.boolean(), text: z.string().max(100_000), files: z.array(File).max(100) };
const ReplyData = z.object({ ...Sent, token: z.string().min(1).max(2_000) });
/** Where a mail stands in its conversation: its own Message-ID, those it answers with the nearest first, and its words without what it quotes. */
const Thread = z.object({ id: z.string().max(1_000).optional(), answers: z.array(z.string().max(1_000)).max(100), text: z.string().max(100_000).optional() });
const MailData = z.object({ ...Sent, thread: Thread.optional(), address: z.string().min(1).max(320), subject: z.string().max(2_000).optional() });
export type MailData = z.infer<typeof MailData>;
type SentData = z.infer<typeof ReplyData> | z.infer<typeof MailData>;

/** Why something sent back was not taken. */
type Dropped = 'unvouched' | 'stranger' | 'not-theirs' | 'empty' | 'may-not-file';

export type AnswerTaken = { readonly event: 'taken'; readonly key: string } | { readonly event: 'held'; readonly reason: HeldWhy } | { readonly event: 'dropped'; readonly reason: Dropped };

export interface Event {
  readonly id: string;
  readonly source: string;
  readonly type: string;
  readonly data?: unknown;
}

const issues = (e: z.ZodError): string => e.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ');

type Outcome = 'taken' | 'held' | 'dropped' | 'refused';

/** Counts what came of one answer or one mail, by why, and says it in the log. */
export function countAnswer(ctx: AppContext, kind: 'reply' | 'mail', outcome: Outcome, reason: string, more: Record<string, unknown>): void {
  ctx.metrics.answers.add(1, { kind, outcome, reason });
  ctx.log.info('events.answer', { kind, outcome, reason, ...more });
}

/**
 * Takes one answer or one mail. A refusal here is final and tells Dispatch
 * why, which tells the sender it was not taken: whatever the hub's own rules
 * refuse (the request is locked, the space takes none) is one, never a
 * failure Dispatch tries again for days.
 */
export async function takeAnswer(ctx: AppContext, app: Principal, client: string, event: Event): Promise<AnswerTaken> {
  const kind = event.type === REPLY_EVENT ? 'reply' : 'mail';
  const read = (kind === 'reply' ? ReplyData : MailData).safeParse(event.data);
  if (!read.success) throw badRequest(`a ${event.type} event's data is ${kind === 'reply' ? '{ token, medium, from, vouched, text, files }' : '{ address, subject, medium, from, vouched, text, files }'}: ${issues(read.error)}`);
  const said = (outcome: Outcome, reason: string, more: Record<string, unknown> = {}): void => countAnswer(ctx, kind, outcome, reason, { client, event: event.id, medium: read.data.medium, ...more });
  try {
    const took = await fromPerson(ctx, app, client, event, read.data);
    said(took.event, took.event === 'taken' ? 'taken' : took.reason, took.event === 'taken' ? { key: took.key } : {});
    return took;
  } catch (err) {
    if (!(err instanceof HttpError) || err.status >= 500) throw err;
    said('refused', err.status === 410 ? 'ended' : 'refused', { status: err.status });
    throw err.status === 410 || err.status === 400 ? err : new HttpError(409, err.message);
  }
}

async function fromPerson(ctx: AppContext, app: Principal, client: string, event: Event, d: SentData): Promise<AnswerTaken> {
  if (!d.vouched) return { event: 'dropped', reason: 'unvouched' };
  const from = normalAddress(d.from);
  const sent = 'token' in d ? await mailedNote(ctx.db, app.orgId, d.token) : undefined;
  if (sent && 'token' in d) return fromOutside(ctx, app, client, event, d, from, sent);
  const holder = from && (await holderOrListed(ctx, app.orgId, from));
  const sender = holder && !holder.disabled ? await personPrincipal(ctx.db, holder.userId) : undefined;
  const known = sender?.orgId === app.orgId ? sender : undefined;
  const took = 'token' in d || !from || holder?.disabled ? undefined : await fromContact(ctx, app, client, event, d, from, known);
  if (took) return took;
  if (!known) return { event: 'dropped', reason: 'stranger' };
  return 'token' in d ? reply(ctx, app, client, event, d, known) : mail(ctx, app, client, event, d, known);
}

/** A space that takes mail. */
export type MailSpace = NonNullable<Awaited<ReturnType<typeof spaceByMail>>>;

/** The space that takes mail at an address, when it takes requests and lists in the catalog hold lanes of it. */
async function listsAt(ctx: AppContext, orgId: string, address: string): Promise<{ readonly ws: MailSpace; readonly lanes: readonly ListedLane[] } | undefined> {
  const ws = await spaceByMail(ctx.db, orgId, address);
  const lanes = ws ? listedLanes(spaceLanes(await workspaceById(ctx.db, ws.id))) : [];
  return ws && lanes.length && (await jobKindOf(ctx.db, orgId, { slug: ws.slug }, 'request')) ? { ws, lanes } : undefined;
}

/** Mail from someone outside to a space whose lists in the catalog say who they are; undefined where that is not so, and the mail is judged as any is. */
async function fromContact(ctx: AppContext, app: Principal, client: string, event: Event, d: MailData, from: PersonAddress, sender: Principal | undefined): Promise<AnswerTaken | undefined> {
  const at = await listsAt(ctx, app.orgId, d.address);
  if (!at || (sender && !(await customerOf(ctx, at.ws.id, sender.userId)))) return undefined;
  // One sent again was filed already, whatever the catalog says now.
  const filed = await maybe<{ key: string }>(ctx.db, 'select i.key from item_event_keys k join item_rows i on i.id = k.item_id where k.org_id = $1 and k.key = $2', [app.orgId, keyOf(event)]);
  if (filed) return { event: 'taken', key: filed.key };
  // Someone the hub knows goes on with a request by its thread, with no word from the catalog.
  if (sender && (await itemOfMail(ctx.db, app.orgId, d.thread?.answers ?? []))) return undefined;
  if (!mailTitle(d.subject ?? '', d.text) && !d.files.length) return { event: 'dropped', reason: 'empty' };
  const hold = async (why: HeldWhy): Promise<AnswerTaken> => {
    await holdMail(ctx.db, { orgId: app.orgId, workspaceId: at.ws.id, client, event, sender: from, why }, d);
    return { event: 'held', reason: why };
  };
  let listing: Listing | undefined;
  try {
    listing = await listingOf(ctx, app.orgId, at.lanes, from);
  } catch (err) {
    if (!(err instanceof NoAnswer)) throw err;
    ctx.log.warn('events.mail.unanswered', { workspaceId: at.ws.id, event: event.id, error: err.message });
    return hold('unanswered');
  }
  return (await fileContact(ctx, app, client, event, d, from, at.ws, listing)) ?? hold('unknown');
}

/** Files a mail as its sender's, about the things of the list they are a contact of; or, where no list holds them now, as anyone outside who has a request in the space already. Undefined for one nobody knows. */
export async function fileContact(ctx: AppContext, app: Principal, client: string, event: Event, d: MailData, from: PersonAddress, ws: MailSpace, listing: Listing | undefined, was?: Cut): Promise<AnswerTaken | undefined> {
  const held = listing ? await outsidePerson(ctx.db, app.orgId, from) : (await holdersOf(ctx.db, app.orgId, [from])).get(from);
  const sender = held && !held.disabled ? await personPrincipal(ctx.db, held.userId) : undefined;
  if (!listing) await ctx.db.query('delete from lane_contacts where workspace_id = $1 and user_id = $2', [ws.id, held?.userId ?? '']);
  else if (sender) await keepLane(ctx.db, ws.id, sender.userId, listing.lane);
  if (!sender) return listing ? { event: 'dropped', reason: 'stranger' } : undefined;
  if (!listing && !(await customerOf(ctx, ws.id, sender.userId))?.known) return undefined;
  return mail(ctx, app, client, event, d, sender, { ws, things: listing?.things, was });
}

/** An answer to a note the team sent by mail: a note for the team in its thread, from the address it went to, or from the same person by another of theirs. */
async function fromOutside(ctx: AppContext, app: Principal, client: string, event: Event, d: z.infer<typeof ReplyData>, from: string | undefined, m: MailedNote): Promise<AnswerTaken> {
  if (!from) return { event: 'dropped', reason: 'stranger' };
  const held = await holdersOf(ctx.db, app.orgId, [from, m.address]);
  const holder = held.get(from);
  if (from !== m.address && (!holder || holder.userId !== held.get(m.address)?.userId)) return { event: 'dropped', reason: 'not-theirs' };
  if (holder?.disabled) return { event: 'dropped', reason: 'stranger' };
  if (!m.open) throw new HttpError(410, 'this note takes no answer any more: the request it was about is gone');
  const words = await keptWords(d, NOTE_MAX);
  if (!words.text) return { event: 'dropped', reason: 'empty' };
  const person = holder && (await personPrincipal(ctx.db, holder.userId));
  const answer = await noteFromMail(ctx, person ?? app, m, from, words.text, keyOf(event));
  await rest(ctx, app, client, event, m.item, person, d, words, await noteBy(ctx, app.orgId, event, true));
  return { event: 'taken', key: answer.key };
}

/** The note an event wrote, which its files go with; none where it answered a question. */
async function noteBy(ctx: AppContext, orgId: string, event: Event, team: boolean): Promise<OnNote | undefined> {
  const row = await maybe<{ position: string }>(ctx.db, "select e.position from item_event_keys k join item_events e on e.item_id = k.item_id and e.position = k.position where k.org_id = $1 and k.key = $2 and e.type = 'noted'", [orgId, keyOf(event)]);
  return row && { id: Number(row.position), team };
}

/** The words to keep of what was sent, swept, no longer than `max`; the whole of longer ones goes along as a file. */
export async function keptWords(d: { readonly text: string; readonly files: readonly { readonly name: string }[] }, max: number, was?: Cut): Promise<{ readonly text: string; readonly whole?: Uint8Array; readonly sweep: Sweeper }> {
  const sweep = sweeper(was);
  const words = sweep.take(d.text.trim());
  const text = words || (d.files.length ? `Sent ${d.files.length === 1 ? 'a file' : `${d.files.length} files`}, with no words.` : '');
  if (text.length <= max) return { text, sweep };
  const more = '\n\n(The rest is in the file message.txt.)';
  // Dispatch sends words it had to cut as a file of that name itself.
  return { text: `${text.slice(0, max - more.length).trimEnd()}${more}`, ...(d.files.some((f) => f.name === 'message.txt') ? {} : { whole: new TextEncoder().encode(words) }), sweep };
}

/** The steps after the words are in, each done once for an event: what was cut out of them is said on the item, and its files wait for their sweep. */
async function rest(ctx: AppContext, app: Principal, client: string, event: Event, item: string, sender: Principal | undefined, d: SentData, words: Awaited<ReturnType<typeof keptWords>>, on?: OnNote): Promise<void> {
  const sent = `${event.source}\n${event.id}`;
  const cut = words.sweep.cut();
  if (cut.count) await noteOn(ctx, app, item, { type: 'masked', count: cut.count, kinds: cut.kinds }, `swept:${await sha256(sent)}`);
  if (words.whole) await holdFiles(ctx, app.orgId, client, item, `${sent}\nwhole`, [{ name: 'message.txt', bytes: words.whole }], sender?.userId, on);
  for (const f of d.files.filter((x) => x.size > SENT_FILE_MAX)) await noteOn(ctx, app, item, { type: 'withheld', file: sweeper().take(f.name), why: 'size' }, `swept:${await sha256(`${sent}\n${f.path}`)}`);
  await holdAnswered(ctx, app.orgId, client, item, sent, d.files.filter((x) => x.size <= SENT_FILE_MAX), sender?.userId, on);
}

const keyOf = (event: Event): string => `event:${event.source}:${event.id}`.slice(0, 200);

/** The request a token still answers, as the person it was sent to reads it; undefined once they stopped watching or may not read it. */
async function standing(ctx: AppContext, orgId: string, raw: string): Promise<{ readonly f: Found; readonly person: string; readonly question: string | null; readonly note?: { readonly id: number; readonly team: boolean } } | undefined> {
  const t = await replyToken(ctx.db, orgId, raw);
  const person = t && (await personPrincipal(ctx.db, t.user_id));
  if (!t || !person) return undefined;
  const f = await readable(ctx, person, t.item_id);
  return f && (!t.follows || f.item.watchers.includes(t.user_id)) ? { f, person: t.user_id, question: t.question_id, ...(t.note_id === null ? {} : { note: { id: Number(t.note_id), team: t.note_team } }) } : undefined;
}

/** The request as someone reads it; undefined when they do not. */
const readable = (ctx: AppContext, p: Principal, id: string): Promise<Found | undefined> =>
  findReadableById(ctx, p, id).catch((err: unknown) => {
    if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return undefined;
    throw err;
  });

/** Whether someone who holds another person's notice, passed on to them, may write on the request themselves. */
function writesOn(f: Found): boolean {
  try {
    requireAuthorOrAsker(f);
    return true;
  } catch {
    return false;
  }
}

async function reply(ctx: AppContext, app: Principal, client: string, event: Event, d: z.infer<typeof ReplyData>, sender: Principal): Promise<AnswerTaken> {
  const at = await standing(ctx, app.orgId, d.token);
  if (!at) throw new HttpError(410, 'this notice takes no answer any more: whoever it told stopped watching the request, or can no longer read it');
  const theirs = at.person === sender.userId;
  const f = theirs ? at.f : await readable(ctx, sender, at.f.item.id);
  if (!f || !(theirs || writesOn(f))) return { event: 'dropped', reason: 'not-theirs' };
  const words = await keptWords(d, NOTE_MAX);
  if (!words.text) return { event: 'dropped', reason: 'empty' };
  const answer = (await asAnswer(ctx, sender, f, at.question, words.text, keyOf(event))) ?? (await asNote(ctx, sender, f, at.note, theirs, words.text, keyOf(event)));
  await rest(ctx, app, client, event, f.item.id, sender, d, words, await noteBy(ctx, app.orgId, event, staysWithTeam(f, sender, at.note)));
  return { event: 'taken', key: answer.key };
}

/** The words as an answer to the question the notice asked; undefined where they are a note: it is closed, it asks someone else, or only a press decides it. */
async function asAnswer(ctx: AppContext, sender: Principal, f: Found, question: string | null, text: string, key: string): Promise<WriteAnswer | undefined> {
  const q = question ? f.item.questions.find((x) => x.id === question) : undefined;
  if (!q || q.gate || q.approval || q.needs === 'secret' || !mayAnswer(f, q, sender)) return undefined;
  // Whether it is solved is said with a clear yes or no; any other words are a note, and move nothing.
  const said = isSolvedAsk(q) ? solvedWord(text) : undefined;
  if (isSolvedAsk(q) && !said) return undefined;
  try {
    return await answerQuestion(ctx, sender, f.item.key, { ...(said ?? { text }), question: q.id }, key);
  } catch (err) {
    // Someone answered it since it was read.
    if (err instanceof HttpError && err.status === 409) return undefined;
    throw err;
  }
}

/** A mail's words as an answer to whether it is solved: a yes or a no that stands by itself as the first word, and what follows it. */
export function solvedWord(text: string): { readonly option: string; readonly text?: string } | undefined {
  const m = /^(yes|no)(?:,? (?:it did|not yet|it did not|it didn't))?\s*(?:[.,!:;]+|\n|$)\s*([\s\S]*)$/i.exec(text.trim());
  if (!m) return undefined;
  const more = m[2]!.trim();
  return { option: m[1]!.toLowerCase() === 'yes' ? SOLVED : NOT_SOLVED, ...(more ? { text: more } : {}) };
}

/** Whether an answer stays with the team: the note was the team's, and no asker says it, whose words are always public. */
const staysWithTeam = (f: Found, sender: Principal, on: { readonly team: boolean } | undefined): boolean => on?.team === true && !askersWords(f, sender, false);

/** The words as a note: in the talk the notice was about, or on its own once the note that began it was taken back. Words on a note only the team reads stay with the team, unless the asker says them: an asker's words are always public. */
async function asNote(ctx: AppContext, sender: Principal, f: Found, on: { readonly id: number; readonly team: boolean } | undefined, theirs: boolean, text: string, key: string): Promise<WriteAnswer> {
  const input = { byMail: true, audience: staysWithTeam(f, sender, on) ? 'team' : 'public', ...(theirs ? { replied: true as const } : {}) } as const;
  if (on && (await maybe(ctx.db, `select 1 from item_events e where e.item_id = $1 and e.position = $2 and ${UNRETRACTED('e')}`, [f.item.id, on.id]))) return note(ctx, sender, f.item.key, text, key, { ...input, replyTo: on.id });
  return note(ctx, sender, f.item.key, text, key, input);
}

/** The longest words a request filed from a mail starts with: what an app may send. */
export const BODY_MAX = 20_000;

/** What someone on a request's mail thread wrote, as a public note of theirs, whether they read the request or not. */
export async function theirNote(ctx: AppContext, sender: Principal, item: string, text: string, key: string): Promise<WriteAnswer> {
  const f = await readable(ctx, sender, item);
  return f ? note(ctx, sender, f.item.key, text, key, { audience: 'public', replied: true, byMail: true }) : noteFromThread(ctx, sender, item, text, key);
}

/** Mail on the thread of a request the hub holds: its new words, as its sender's public note. */
async function onThread(ctx: AppContext, app: Principal, client: string, event: Event, d: MailData, sender: Principal, item: string, was?: Cut): Promise<AnswerTaken> {
  const words = await keptWords(d, NOTE_MAX, was);
  if (!words.text) return { event: 'dropped', reason: 'empty' };
  const answer = await theirNote(ctx, sender, item, words.text, keyOf(event));
  await rest(ctx, app, client, event, item, sender, d, words);
  if (d.thread?.id) await keepMail(ctx.db, app.orgId, item, d.thread.id);
  return { event: 'taken', key: answer.key };
}

/** Someone outside the organization, and whether this space holds a request of theirs already; undefined for one of its people. */
const customerOf = (ctx: AppContext, workspaceId: string, userId: string): Promise<{ readonly known: boolean } | undefined> =>
  maybe<{ known: boolean }>(ctx.db, 'select exists (select 1 from items i where i.workspace_id = $1 and i.asker_id = u.id) as known from users u where u.id = $2 and u.outside', [workspaceId, userId]);

async function mail(ctx: AppContext, app: Principal, client: string, event: Event, d: MailData, sender: Principal, more: { /** The space it is filed in, where that is known already. */ readonly ws?: MailSpace; /** What the catalog says they belong to. */ readonly things?: readonly ThingRef[] | undefined; /** What was cut out of it while it was held. */ readonly was?: Cut | undefined } = {}): Promise<AnswerTaken> {
  const on = await itemOfMail(ctx.db, app.orgId, d.thread?.answers ?? []);
  if (on) return onThread(ctx, app, client, event, { ...d, text: d.thread?.text ?? d.text, files: d.files.filter((f) => !f.quoted) }, sender, on, more.was);
  const ws = more.ws ?? (await spaceByMail(ctx.db, app.orgId, d.address));
  const kind = ws && (await jobKindOf(ctx.db, app.orgId, { slug: ws.slug }, 'request'));
  if (!ws || !kind) throw new HttpError(409, `no space takes requests by mail at ${d.address}`);
  const words = await keptWords(d, BODY_MAX, more.was);
  const title = mailTitle(words.sweep.take(d.subject ?? ''), words.text);
  if (!title) return { event: 'dropped', reason: 'empty' };
  const space = (await maybe<Space & { readonly name: string }>(ctx.db, 'select id, org_id, kind, owner_user_id, name from workspaces where id = $1', [ws.id]))!;
  const customer = await customerOf(ctx, ws.id, sender.userId);
  // A customer asks again where a desk took their mail before, whoever else may file there, and nowhere else: they are told of no space they cannot ask for.
  if (customer && !customer.known && !more.things) return { event: 'dropped', reason: 'may-not-file' };
  if (!customer && !(await filesInto(ctx.db, space, sender.userId, sender.teamIds))) {
    await notifyPerson(ctx, { orgId: app.orgId, workspaceId: null, userId: sender.userId, kind: 'request', title: `Your request to ${space.name} was not filed`, body: `You sent "${title}" to ${d.address}. ${space.name} takes requests only from its members and the people it names. Ask ${await whomToAsk(ctx.db, space)} to add you, then send it again.`, once: `mail-refused:${keyOf(event)}`, answers: true });
    return { event: 'dropped', reason: 'may-not-file' };
  }
  const key = keyOf(event);
  const answer = await put(ctx, sender, { kind: kind.address, title, copied: true, body: words.text, mailed: true, ...(customer ? { customer: {}, for: d.from, things: more.things } : {}) }, key);
  const item = await maybe<{ item_id: string }>(ctx.db, 'select item_id from item_event_keys where org_id = $1 and key = $2', [app.orgId, key]);
  if (item) {
    await rest(ctx, app, client, event, item.item_id, sender, d, words);
    if (d.thread?.id) await keepMail(ctx.db, app.orgId, item.item_id, d.thread.id);
  }
  return { event: 'taken', key: answer.key };
}
