/**
 * A note on an item (VAN-3006): what a person or an agent says on it, where
 * it came from when another place wrote it, the run it is addressed to, and
 * on a request who it is for (VAN-3155).
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { replied, type Then } from '../service-desk/reply.ts';
import { dayNames } from '../journal/goal-notes.ts';
import { findReadable, requireAuthorOrAsker, requireMayReply, type Found } from './access.ts';
import type { Audience, NoteFile } from './audience.ts';
import { audienceOf } from './audience-rule.ts';
import { embeddedIn } from './file-names.ts';
import { answerFrom, answerMoves, type AnswerFrom } from './help-answer.ts';
import { membersOf, namedBy } from './gate.ts';
import { addressesFor, keepMails } from './note-mail.ts';
import { filesOf } from './item-pages.ts';
import { rootOf } from './kinds.ts';
import { namedOthers } from './note-names.ts';
import { replaceable, threadOf } from './note-thread.ts';
import { logOf } from './public-view.ts';
import { heldFor, heldSays } from './reply-hold.ts';
import { isRequest } from './risk.ts';
import { NEXT_ROUND, NOTE_MAX, working } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

export interface NoteInput {
  /** A link to where the note came from (VAN-3085). */
  readonly from?: string | undefined;
  /** The run it is addressed to (VAN-3065): `run` for the one working the item now, or its next round when none is, or one run by id. */
  readonly to?: string | undefined;
  /** On a request: who it is for; the team when absent. */
  readonly audience?: Audience | undefined;
  /** A reply to whoever asked that waits for a person's Send (VAN-3163 point 4): it goes alone, on a request. */
  readonly draft?: boolean | undefined;
  /** The files it speaks of, by their ids on the item: each is read by whoever reads the note. */
  readonly files?: readonly string[] | undefined;
  /** The note or question it answers, by its id: an answer to an answer joins the same thread. */
  readonly replyTo?: number | undefined;
  /** The earlier note whose place it takes: that one leaves the notes, and the history keeps it. */
  readonly replaces?: number | undefined;
  /** It answers a notice the hub sent its writer of a request, by a reply (VAN-3155): whoever reads the request may say it. */
  readonly replied?: true | undefined;
  /** Who it is for, on an agent's note: the people of the item, or whoever works it next. */
  readonly reader?: 'person' | 'agent' | undefined;
  /** People outside the request it is sent to by mail, each by address or by their id here (VAN-3155 point 10): it stays a note for the team. */
  readonly sendTo?: readonly string[] | undefined;
  /** It answers the request from the space's help pages (VAN-3155 point 6): each page it rests on, and the words on it that answer. */
  readonly answerFrom?: readonly AnswerFrom[] | undefined;
  /** On a service desk's ticket: what the desk does next, and by when. */
  readonly then?: Then | undefined;
  /** Its writer said it in a mail they answered. */
  readonly byMail?: true | undefined;
  /** The journal wrote it from a day that names the item by key. */
  readonly dayOwn?: boolean | undefined;
}

/** The files a note names, as it keeps them: each on the item, and for a public reader each one they may open. */
async function filesNamed(db: Db, ctx: AppContext, f: Found, ids: readonly string[]): Promise<NoteFile[]> {
  if (!ids.length) return [];
  const rows = await db.query<{ id: string; name: string }>('select id, name from item_files where item_id = $1 and id = any($2::text[])', [f.item.id, [...ids]]);
  const may = f.publicly ? (await logOf(ctx, f)).files : undefined;
  return ids.map((id) => {
    const row = rows.find((r) => r.id === id);
    if (!row || (may && !may.has(id))) throw new HttpError(404, `${f.item.key} has no file ${id}; attach it first, then name it on the note`);
    return { id: row.id, name: row.name };
  });
}

/** The files a note's words embed, as it keeps them; a name that is no file this writer may read stays words. */
export async function embedsOf(ctx: AppContext, f: Found, text: string): Promise<NoteFile[]> {
  if (!text.includes('![') || !f.item.files) return [];
  return embeddedIn(text, await filesOf(ctx, f)).map((x) => ({ id: x.id, name: x.name }));
}

/** Writes a note. A goal's journal day that names it by key notes it itself, so no other note from that day replaces its lines (VAN-3085). */
export async function note(ctx: AppContext, p: Principal, ref: string, text: string, key: string | undefined, input: NoteInput = {}): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findReadable(ctx, p, ref);
  if (input.replied) requireMayReply(f);
  else requireAuthorOrAsker(f);
  const { from, to } = input;
  const words = text.trim();
  if (!words) throw badRequest('a note has text');
  if (input.answerFrom && (input.audience === 'team' || to !== undefined || from !== undefined || input.sendTo?.length || input.replyTo !== undefined || input.replaces !== undefined)) throw badRequest('an answer from the help pages is a public note by itself: leave out to, from, send_to, reply_to, replaces, and an audience of team');
  if (input.draft && (!isRequest(f.kind.definition) || f.publicly)) throw badRequest(`a draft is a reply to whoever asked for a request, written by its team; leave draft out on ${f.item.key}`);
  if (input.draft && (input.audience !== undefined || to !== undefined || from !== undefined || input.sendTo?.length || input.then)) throw badRequest('a draft is a note for the team until a person sends it: leave out audience, to, from, send_to, and then');
  const answered = input.answerFrom && (await answerFrom(ctx, p, f, input.answerFrom, words));
  const t = answered?.text ?? words;
  if (t.length > NOTE_MAX) throw badRequest(tooLong('note', t.length, `a note is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  if (from !== undefined && !/^https?:\/\/\S{1,2000}$/.test(from)) throw badRequest('from is the link to where the note came from, an http or https URL');
  if (from && !input.dayOwn && rootOf(f.kind.definition) === 'goal' && (await dayNames(ctx, p.orgId, from, f.item.key))) return { status: 'unchanged', line: `${f.item.key}: the day names it by key, so its own note stands; nothing noted`, key: f.item.key };
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  if (to !== undefined && !/^[\w:.-]{1,120}$/.test(to)) throw badRequest('to is run, for the run working the item or its next round, or a run by its id');
  const mails = input.sendTo?.length ? await addressesFor(ctx, p, f, input.sendTo, t) : [];
  if (mails.length && input.audience === 'public') throw badRequest('a note sent by mail to people outside the request is for the team; leave audience out');
  if (mails.length && (to !== undefined || from !== undefined)) throw badRequest('a note sent by mail goes to people; leave to and from out');
  // The asker never sees a note sent to others, whoever wrote it.
  const said = mails.length || input.draft ? 'team' : audienceOf(f, p, answered ? 'public' : input.audience);
  const plain = f.publicly ? { plain: true as const } : {};
  const held = said === 'public' ? await heldFor(ctx.db, f.kind.definition, f.item, { p, ...plain, ...(input.byMail ? { byMail: true as const } : {}) }) : undefined;
  const draft = input.draft || held !== undefined;
  const audience = held ? 'team' : said;
  const named = await filesNamed(ctx.db, ctx, f, [...new Set(input.files ?? [])]);
  // A file its words embed is one it speaks of, so whoever reads the note sees the picture.
  const files = [...named, ...(await embedsOf(ctx, f, t)).filter((x) => !named.some((n) => n.id === x.id))];
  if (mails.length && files.length) throw badRequest('a note sent by mail carries words alone; leave its files out, or say where they are');
  const names = await namedOthers(ctx.db, p, f.item.workspaceId, t);
  if (input.replyTo !== undefined && input.replaces !== undefined) throw badRequest('a note answers a thread, or takes the place of a note, never both');
  const beside = await replied(ctx, p, f, { then: draft ? undefined : input.then, toAsker: audience === 'public' });
  return commit({ ctx, p, key, ...plain, ...(input.byMail ? { byMail: true as const } : {}) }, f.item.id, async (tx, before) => {
    const re = input.replyTo === undefined ? undefined : (await threadOf(tx, f, before!, input.replyTo)).root;
    const old = input.replaces === undefined ? undefined : await replaceable(ctx, tx, p, f, before!, input.replaces);
    // The run a note to `run` reaches: the one a runtime reports at work, else the one whose claim holds, else the next round.
    const claimed = before!.claim && Date.parse(before!.claim.until) > Date.now() ? before!.claim.run : undefined;
    const run = to === 'run' ? (working(before!.live) ? before!.live.run : (claimed ?? NEXT_ROUND)) : to;
    const sent = await keepMails(tx, p.orgId, before!.id, mails);
    const toRun = run === undefined ? '' : run === NEXT_ROUND ? ', for the next round' : `, to run ${run}`;
    const who = draft ? (held ? heldSays(held) : ', a draft for the team: a person reads it, changes what they like, and presses Send') : audience === undefined ? '' : audience === 'public' ? ', public: whoever reads it in public reads this too' : `, for the team${sent.length ? `, by mail to ${mails.join(', ')}` : ''}`;
    const after = beside(before!);
    await after.keep?.(tx);
    const then = answered && (await answerMoves(tx, f, before!, draft));
    return { events: [{ id: before!.id, data: { type: 'noted', text: t, ...(from ? { from } : {}), ...(run ? { to: run } : {}), ...(input.reader ? { reader: input.reader } : {}), ...(audience === 'public' ? { audience } : {}), ...(draft ? { draft: true as const } : {}), ...(answered ? { answer: answered.pages } : {}), ...(files.length ? { files } : {}), ...(re !== undefined ? { re } : {}), ...(old !== undefined ? { replaces: old } : {}), ...(names.length ? { names } : {}), ...(sent.length ? { sent } : {}) } }, ...(then?.events ?? []), ...after.events], line: `${re !== undefined ? `answered note ${re}` : 'noted'} on ${before!.key}${old !== undefined ? `, in place of note ${old}` : ''}${toRun}${from ? `, from ${from}` : ''}${who}${then?.said ?? ''}${after.said}${draft && input.then ? '; the ticket has no next step from it yet: say it when you send it' : ''}`, key: before!.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}
