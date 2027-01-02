/** An item's notes over HTTP: read them, write one, answer one, settle or open one again, and change or take back what was said. */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { badRequest } from '../http.ts';
import { documentReaders } from '../mentions.ts';
import { findItem, findReadable } from '../tracking/access.ts';
import { editNote, retractNote } from '../tracking/note-fix.ts';
import { reopenNote, settleNote } from '../tracking/note-thread.ts';
import { notes } from '../tracking/read.ts';
import { sendDraft } from '../tracking/reply-send.ts';
import { note } from '../tracking/write.ts';
import type { HubEnv } from '../web/env.ts';
import { body, principal } from './common.ts';
import { answer, AudienceWord, idempotencyKey, intParam, item, NoteBody, ThenBody } from './items.ts';
import type { OpenApiRegistry } from './openapi.ts';

const NoteSettleBody = z.object({ outcome: z.string() }).strict();
const NoteEditBody = z.object({ text: z.string().optional(), audience: AudienceWord.optional() }).strict();
const NoteSendBody = z.object({ text: z.string(), then: ThenBody.optional() }).strict();
const NoteRetractBody = z.object({ reason: z.string().optional() }).strict();

/** A note's id in a path: the number #notes shows. */
function noteId(c: Context<HubEnv>): number {
  const n = Number(c.req.param('note'));
  if (!Number.isSafeInteger(n) || n < 1) throw badRequest('a note is named by the id #notes shows, a whole number');
  return n;
}

export function itemNoteRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/items/:item/notes', summary: "An item's notes, a page of threads at a time: what waits on someone first, then what was settled and how, then the rest, each newest first. before is the id of the last thread read", tag: 'items', params: ['item'], query: ['before', 'limit'], auth: 'viewer' });
  app.get('/items/:item/notes', async (c) => c.json(await notes(ctx, await findReadable(ctx, principal(c), item(c)), { ...(intParam(c.req.query('before'), 'before') ? { before: intParam(c.req.query('before'), 'before')! } : {}), ...(intParam(c.req.query('limit'), 'limit') ? { limit: intParam(c.req.query('limit'), 'limit')! } : {}) })));

  reg.add({ method: 'get', path: '/items/:item/people', summary: 'The people a note on the item may name as <@id>: everyone who may read its space', tag: 'items', params: ['item'], auth: 'viewer' });
  app.get('/items/:item/people', async (c) => {
    const f = await findItem(ctx, principal(c), item(c));
    return c.json({ people: (await documentReaders(ctx.dbRead, f.item.orgId, f.item.workspaceId)).map((r) => ({ id: r.id, label: r.label })) });
  });

  reg.add({ method: 'post', path: '/items/:item/notes', summary: 'note: a note on the item; a longer text is a file. from: the link to where it came from; the item shows the newest note from each place', tag: 'items', params: ['item'], body: { text: 'the note', audience: 'optional, on a request: public for a reply its asker reads, team for a note its team alone reads, as it is when left out. Where someone outside the organization asked, a public note no person wrote at their own browser is kept as a draft; so is any where the request\'s type names who approves its replies (VAN-3163)', draft: 'optional, on a request: true writes a reply as a draft for the team, which goes to whoever asked only when a person presses Send on it', files: "optional: the ids of the item's files the note speaks of; whoever reads the note reads them", answerFrom: 'optional, for an agent on a question whose type answers from the help pages: the pages the public answer rests on, each {page, quote}, the quote exact words on that page', sendTo: 'optional, on a request: the email addresses of up to ten people outside it, each of whom gets the note by mail with the title alone; it is a note for the team, and what they answer joins its thread', from: 'optional: an http or https link to where it came from', to: 'optional: run, to the run working the item (or its next round when none works it), or a run by its id; the broker carries it to the runtime', then: "optional, on a ticket of a service desk, by the people who work it: what the desk does next. { what: 'write', at } says it writes again by that time; { what: 'wait', at } that it waits for whoever asked, and asks them again at that time, or after the desk's usual wait with no at. Their answer, or anyone's from outside the team, ends it. A reply to whoever asked by someone on the desk puts a ticket nobody has in their name", replyTo: 'optional: the note or question it answers, by the id #notes shows; an answer to an answer joins the same thread', replaces: 'optional: the earlier note whose place it takes, by its id: that one leaves #notes and the item page, and the history keeps it' }, auth: 'author', responses: { '404': 'no such note or question', '409': 'the note it answers or replaces was taken back' } });
  app.post('/items/:item/notes', async (c) => {
    const b = await body(c, NoteBody);
    return answer(c, await note(ctx, principal(c), item(c), b.text, idempotencyKey(c), b));
  });

  reg.add({ method: 'patch', path: '/items/:item/notes/:note', summary: "edit a note's words, or on a request who it is for (audience team or public, VAN-3155): its author, the item's owner, the owner of its kind's space, or a Platform admin. note is the id #notes shows. The history keeps what it said before", tag: 'items', params: ['item', 'note'], body: { text: 'optional: the new words', audience: 'optional: team or public' }, auth: 'viewer', responses: { '403': 'not the note\'s author, the item\'s owner, or a space owner', '404': 'no such note', '409': 'the note is retracted' } });
  app.patch('/items/:item/notes/:note', async (c) => answer(c, await editNote(ctx, principal(c), item(c), { id: noteId(c), ...(await body(c, NoteEditBody)) }, idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/notes/:note/retract', summary: 'retract a note, by the people who may edit it: it leaves #notes, the item page, and every count, and its history line stays. reason says why', tag: 'items', params: ['item', 'note'], body: { reason: 'optional: why it goes' }, auth: 'viewer', responses: { '403': 'not the note\'s author, the item\'s owner, or a space owner', '404': 'no such note' } });
  app.post('/items/:item/notes/:note/retract', async (c) => answer(c, await retractNote(ctx, principal(c), item(c), { id: noteId(c), reason: (await body(c, NoteRetractBody)).reason }, idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/notes/:note/send', summary: 'send a draft reply to whoever asked for a request (VAN-3163): a person presses it at their own browser, and no agent, key, or app may. text is the reply as they read it, and it goes out in those words. Where the type names who approves a reply, changed words are kept and wait for a new yes', tag: 'items', params: ['item', 'note'], body: { text: 'the reply, word for word as its sender read it', then: "optional, on a service desk's ticket: what the desk does next, as on a note" }, auth: 'author', responses: { '403': 'not a person at their own browser', '404': 'no such note', '409': 'it was sent or thrown away already, or an approver has not said yes' } });
  app.post('/items/:item/notes/:note/send', async (c) => answer(c, await sendDraft(ctx, principal(c), item(c), { id: noteId(c), ...(await body(c, NoteSendBody)) }, idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/notes/:note/settle', summary: 'settle a note and its answers: `outcome` is one line that says what came of it, and stays on the page. note is any note of the thread, by the id #notes shows. An open question is settled by its answer', tag: 'items', params: ['item', 'note'], body: { outcome: 'what came of it, in one line' }, auth: 'author', responses: { '404': 'no such note', '409': 'the question is still open, or the note was taken back' } });
  app.post('/items/:item/notes/:note/settle', async (c) => answer(c, await settleNote(ctx, principal(c), item(c), { id: noteId(c), outcome: (await body(c, NoteSettleBody)).outcome }, idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/notes/:note/reopen', summary: 'open a settled note, or an answered question, again', tag: 'items', params: ['item', 'note'], auth: 'author', responses: { '404': 'no such note' } });
  app.post('/items/:item/notes/:note/reopen', async (c) => answer(c, await reopenNote(ctx, principal(c), item(c), { id: noteId(c) }, idempotencyKey(c))));

  return app;
}
