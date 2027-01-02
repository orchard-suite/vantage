/** A service desk over HTTP (VAN-5108, VAN-3224): the calls its people owe, and taking the next ticket. */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { callsOwed, phonesToPick } from '../service-desk/calls.ts';
import { bringMail, noAnswer, ownDesk, setOwnDesk } from '../service-desk/mail-bring.ts';
import { mailRows } from '../service-desk/mail.ts';
import { worked } from '../service-desk/queue.ts';
import { handOn } from '../service-desk/hand.ts';
import { setAway } from '../service-desk/away.ts';
import { deskCustomers, ticketsNamed } from '../service-desk/customers/book.ts';
import { customerStory, ticketCustomer } from '../service-desk/customers/story.ts';
import { giveOut } from '../service-desk/give.ts';
import { casesOf } from '../service-desk/numbers/cases.ts';
import { beforeOf, numbersDesks } from '../service-desk/numbers/look.ts';
import { setMonthly } from '../service-desk/numbers/monthly.ts';
import { liveNumbersOf } from '../service-desk/numbers/numbers.ts';
import { personNumbersOf } from '../service-desk/numbers/person.ts';
import { WHATS, type What } from '../service-desk/numbers/shape.ts';
import { keepNote, NOTE_MAX, personOn } from '../service-desk/numbers/talk-note.ts';
import { onThePhones, teamLive } from '../service-desk/team-calls.ts';
import { calledInVain } from '../service-desk/called.ts';
import { checkedAnswer, decide, mayDecide, placeOf } from '../service-desk/playbook/decide.ts';
import { gotIt } from '../service-desk/playbook/news.ts';
import { AnswerBody, DecideBody, PlaySent, toldBy } from '../service-desk/playbook/sent.ts';
import { NEWS_MAX } from '../service-desk/playbook/words.ts';
import { changesOf } from '../service-desk/playbook/facts.ts';
import { dropPlay, playsIn, savePlay } from '../service-desk/playbook/plays-store.ts';
import { askDraft, draftOn } from '../service-desk/draft.ts';
import { press } from '../service-desk/steps.ts';
import { takeNext } from '../service-desk/take.ts';
import type { HubEnv } from '../web/env.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { body, principal, who } from './common.ts';
import { idempotencyKey } from './items.ts';
import type { OpenApiRegistry } from './openapi.ts';

const TakeBody = z.object({ ticket: z.string().min(1).max(64).optional() }).strict();

const HandBody = z.object({ ticket: z.string().min(1).max(64), to: z.string().min(1).max(200), why: z.string().trim().min(1, 'say why in a line, so whoever gets it knows').max(2000) }).strict();

const ReadBody = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(50) }).strict();

const MailBody = z.object({ mail: z.string().min(1).max(300), desk: z.string().min(1).max(200).optional() }).strict();
const DoneBody = MailBody.omit({ desk: true });
const OwnBody = z.object({ desk: z.string().min(1).max(200).nullable() }).strict();

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a day is YYYY-MM-DD');
const AwayBody = z.object({ desk: z.string().min(1).max(200), who: z.string().min(1).max(200).optional(), back: Day.nullable(), starts: Day.optional(), cover: z.string().min(1).max(200).nullable().optional() }).strict();
const GiveBody = z.object({ desk: z.string().min(1).max(200), give: z.array(z.object({ id: z.string().min(1).max(300), to: z.string().min(1).max(200).nullable() }).strict()).min(1).max(100) }).strict();

const NoteBody = z.object({ desk: z.string().min(1).max(200), who: z.string().min(1).max(64), text: z.string().max(NOTE_MAX) }).strict();
const MonthlyBody = z.object({ on: z.boolean() }).strict();

const CalledBody = z.object({ ticket: z.string().min(1).max(64) }).strict();

const TELL_WORDS = { new: `what is new, in one line of at most ${NEWS_MAX.line} characters, which each person on the desk reads until they press Got it; needed when the change is real and somebody else works the desk`, why: 'why, as it finishes "they changed it because" (optional)' };
const PLAY_WORDS = { title: 'what goes wrong, as it follows "when": "A till will not open"', types: 'the types of request it is for, by name; any when left out', steps: '[{ id, kind: do | ask | reply | call | later, text, link, opens, who, phone, when }], in order; id is left out on a new step, link (https, with {ticket}, {title}, {name}, or {email} filled in) and opens go with do, who and phone with call, when (morning, or a length such as 2h or 1d) with later', ...TELL_WORDS };
const PressBody = z.object({ ticket: z.string().min(1).max(64), play: z.string().min(1).max(64), step: z.string().min(1).max(64).optional(), done: z.boolean().default(true), said: z.string().max(500).optional() }).strict();
const DraftBody = z.object({ ticket: z.string().min(1).max(64) }).strict();

export function serviceDeskApi(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  /** The desks a request counts, and how far back. */
  const looked = async (c: Context<HubEnv>) => {
    const { desk, all } = await numbersDesks(ctx, principal(c), c.req.param('space'));
    return { desks: c.req.query('all') && desk.mine ? all : [desk], before: beforeOf(c.req.query('before')) };
  };

  reg.add({ method: 'get', path: '/service-desk/calls', summary: "The missed calls the caller's desks owe (VAN-3224), the one that runs out first at the top: each came to a phone queue a desk names, or to one the caller answers or runs, and nobody has reached its caller yet. Read from the estate's catalog as the caller, and kept nowhere", tag: 'service desk', auth: 'user', responses: { '200': '{ calls: [{ id, title, number, since, says, desk, owner, mine, owed: { what, at, late } }], phones }, where phones names who answers the phones of these desks and is there now, when a desk names a phone queue' } });
  app.get('/service-desk/calls', async (c) => {
    const p = principal(c);
    const desks = await worked(ctx, p);
    const [calls, phones] = await Promise.all([callsOwed(ctx, p, desks), onThePhones(ctx, p, desks)]);
    return c.json({ calls, ...(phones ? { phones } : {}) });
  });

  reg.add({ method: 'get', path: '/service-desk/phones', summary: 'The phone queues the catalog shows the caller, by name: what a desk may name as its own', tag: 'service desk', auth: 'user', responses: { '200': '{ phones: [{ id, name }] }' } });
  app.get('/service-desk/phones', async (c) => c.json({ phones: await phonesToPick(ctx, principal(c)) }));

  reg.add({ method: 'get', path: '/service-desk/mail', summary: "The customer mail the caller's desks owe a word (VAN-3224), the one that runs out first at the top: who wrote, when, the subject, and whose mailbox it came to, never its words. Read from the estate's catalog as the caller, and kept nowhere. `own` is the desk whose tickets the caller's own customer mail becomes by itself", tag: 'service desk', auth: 'user', responses: { '200': '{ mail: [{ id, title, from, since, says, desk, owner, mine, owed: { what, at, late } }], own }' } });
  app.get('/service-desk/mail', async (c) => {
    const p = principal(c);
    const [mail, own] = await Promise.all([worked(ctx, p).then((desks) => mailRows(ctx, p, desks)), ownDesk(ctx.dbRead, p.userId)]);
    return c.json({ mail, own });
  });

  reg.add({ method: 'post', path: '/service-desk/mail/bring', summary: "Make a customer's mail a ticket, with its words, its files, and its thread, so what they write next joins it. The words are read once from the mailbox it came to, as the caller, so only the one it came to brings it, and anyone who works the desk what reached the desk's own address alone. Mail on the thread of a ticket becomes a note on that ticket", tag: 'service desk', body: { mail: 'its id in the queue, without `mail:`', desk: "the slug of the desk's space, when it is not the one it came to (optional)" }, auth: 'user', responses: { '200': '{ key, href }', '403': 'it came to somebody else, or the caller has not signed in for their mail', '404': 'it waits no more' } });
  app.post('/service-desk/mail/bring', async (c) => {
    const { mail, desk } = await body(c, MailBody);
    return c.json(await bringMail(ctx, principal(c), mail, desk));
  });
  reg.add({ method: 'post', path: '/service-desk/mail/done', summary: "Say that a customer's mail needs no answer, so it leaves the queue. Only the one it came to, or anyone who works the desk for what reached the desk's own address alone", tag: 'service desk', body: { mail: 'its id in the queue, without `mail:`' }, auth: 'user', responses: { '204': 'kept' } });
  app.post('/service-desk/mail/done', async (c) => {
    await noAnswer(ctx, principal(c), (await body(c, DoneBody)).mail);
    return c.body(null, 204);
  });
  reg.add({ method: 'put', path: '/service-desk/mail/own', summary: "Have the caller's own customer mail become a ticket by itself from now on, on a desk they work, or with null bring each one themselves again", tag: 'service desk', body: { desk: "the slug of the desk's space, or null" }, auth: 'user', responses: { '200': '{ own }' } });
  app.put('/service-desk/mail/own', async (c) => {
    const p = principal(c);
    await setOwnDesk(ctx, p, (await body(c, OwnBody)).desk);
    return c.json({ own: await ownDesk(ctx.db, p.userId) });
  });

  reg.add({ method: 'post', path: '/service-desk/take', summary: "Put the caller's name on a ticket of a desk they work and answer the page to open. With no ticket named, or one somebody took a moment ago, it is the one owed most that nobody has; href is null when nothing is left. Only people who work a desk", tag: 'service desk', body: { ticket: "a ticket's id, as the queue lists it (optional)" }, auth: 'user', responses: { '200': '{ href }' } });
  app.post('/service-desk/take', async (c) => c.json(await takeNext(ctx, principal(c), (await body(c, TakeBody)).ticket)));

  reg.add({ method: 'post', path: '/service-desk/hand', summary: 'Hand a ticket of a desk the caller works on, with a line of why: to someone else who works that desk, who then has it and reads why in a note for the team, or to another desk, whose ticket it becomes and whose followers read why', tag: 'service desk', body: { ticket: "the ticket's key", to: "the email of a person on the ticket's desk, or the slug of another desk's space", why: 'why, in a line' }, auth: 'user', responses: { '200': '{ key, line }', '404': 'no such person on the desk, and no such desk' } });
  app.post('/service-desk/hand', async (c) => c.json(await handOn(ctx, principal(c), await body(c, HandBody), idempotencyKey(c))));

  reg.add({ method: 'post', path: '/service-desk/give', summary: "Give out what a desk owes (VAN-5108): each ticket or missed call goes to someone who works the desk, or with null back to the desk, where anyone may take it. Only whoever runs the desk; anyone on it hands one ticket on with a line of why instead", tag: 'service desk', body: { desk: "the slug of the desk's space", give: '[{ id: a row of the queue, to: an email or null }]' }, auth: 'user', responses: { '200': '{ given }, how many changed hands', '403': 'not whoever runs the desk' } });
  app.post('/service-desk/give', async (c) => {
    const p = principal(c);
    const { desk, give } = await body(c, GiveBody);
    return c.json(await giveOut(ctx, p, who(p), desk, give));
  });

  reg.add({ method: 'put', path: '/service-desk/away', summary: "Say that someone who works a desk is away, and until when, or with back: null that they are here again (VAN-3223). Their tickets stay theirs. Whoever covers has them among their own until then, and with nobody covering they go where the desk's Playbook says. It holds on every desk of theirs the caller may say it for. Anyone for themselves, and for others whoever runs the desk", tag: 'service desk', body: { desk: "the slug of a desk's space", who: 'their email; the caller when left out', back: 'the first day they work again, or null', starts: 'the first day they are away (optional; today)', cover: 'the email of whoever covers (optional)' }, auth: 'user', responses: { '204': 'kept' } });
  app.put('/service-desk/away', async (c) => {
    const p = principal(c);
    await setAway(ctx, p, who(p), await body(c, AwayBody));
    return c.body(null, 204);
  });

  reg.add({ method: 'get', path: '/service-desk/customers', summary: "The customers of the desks the caller works (VAN-5108), each with something open or in touch in the last thirty days: how many tickets, calls, and mails of theirs are open, the longest any of it has waited for the desk in working milliseconds, who of the desk last reached them and how, and how often they called since and nobody answered. Calls and mail are read from the estate's catalog as the caller, and kept nowhere", tag: 'service desk', auth: 'user', responses: { '200': '{ customers: [{ key, name, tickets, calls, mails, wait, late, last: { who, me, at, how }, again }], dayHours }' } });
  app.get('/service-desk/customers', async (c) => {
    const p = principal(c);
    return c.json(await deskCustomers(ctx, p, await worked(ctx, p)));
  });
  reg.add({ method: 'get', path: '/service-desk/customers/tickets', summary: "Whose customer each open ticket of the caller's desks is, as the estate's catalog knows them, by the ticket's id. A ticket of someone it does not know is left out", tag: 'service desk', auth: 'user', responses: { '200': '{ tickets: { <id>: { key, name } } }' } });
  app.get('/service-desk/customers/tickets', async (c) => {
    const p = principal(c);
    return c.json({ tickets: await ticketsNamed(ctx, p, await worked(ctx, p)) });
  });
  reg.add({ method: 'get', path: '/service-desk/customers/ticket/:ticket', summary: "Whose customer one open ticket of the caller's desks is, what else they have open, and whether the one who asked called and nobody has reached them; no customer where the estate's catalog does not know them", tag: 'service desk', auth: 'user', responses: { '200': '{ customer: { key, name, open, called: { at, number } } }, or { customer: null }' } });
  app.get('/service-desk/customers/ticket/:ticket', async (c) => {
    const p = principal(c);
    return c.json({ customer: (await ticketCustomer(ctx, p, await worked(ctx, p), c.req.param('ticket'))) ?? null });
  });
  reg.add({ method: 'get', path: '/service-desk/customers/:key', summary: "One customer as the caller's desks know them: what is open now, then their calls and mail of the last ninety days and their tickets, the newest first. The key is the catalog's <kind>:<key>, or the one the list gives for someone the catalog does not know", tag: 'service desk', auth: 'user', responses: { '200': '{ key, name, open, past: [{ id, kind, at, title, href, says, bad }], last, again, days, dayHours }', '404': 'no such customer, or none the caller may see' } });
  app.get('/service-desk/customers/:key', async (c) => {
    const p = principal(c);
    const story = await customerStory(ctx, p, await worked(ctx, p), c.req.param('key'));
    if (!story) throw notFound('customer');
    return c.json(story);
  });

  reg.add({ method: 'get', path: '/service-desk/team/:space', summary: "What the estate's catalog says of a desk's team now (VAN-5108): the missed calls and the customer mail it owes, each person's calls today and the one they are on, whether they are free, and the calls of its latest working days by hour. Someone who runs the desk also reads what of it needs them. Read as the caller, and kept nowhere. Only people who work the desk", tag: 'service desk', auth: 'user', responses: { '200': '{ rows, people: { <id>: { calls, call, is, since, back } }, calls: { hours, days, lead, rest }, needs }' } });
  app.get('/service-desk/team/:space', async (c) => {
    const p = principal(c);
    const desk = (await worked(ctx, p)).find((d) => d.slug === c.req.param('space'));
    if (!desk) throw notFound('desk');
    return c.json(await teamLive(ctx, p, desk));
  });

  reg.add({ method: 'get', path: '/service-desk/numbers/:space', summary: "What the estate's catalog says of how a desk did over thirty days (VAN-5108): the calls answered, how soon a missed caller and a customer's mail heard back, how much mail reaches the desk's own address over twelve weeks, and each customer's tickets and calls. Read as the caller, and kept nowhere. Anyone who stands on the desk, a reader of its numbers too, and Platform admins", tag: 'service desk', query: ['all', 'before'], auth: 'user', responses: { '200': '{ calls, says, mail: { points, goal, customers }, customers: [{ key, name, tickets, calls, again, solve, asks }], more, desks }; all=1 counts every desk the caller stands on, and before=n the thirty days that many times earlier' } });
  app.get('/service-desk/numbers/:space', async (c) => {
    const p = principal(c);
    const { desks, before } = await looked(c);
    return c.json(await liveNumbersOf(ctx, p, desks, before));
  });
  reg.add({ method: 'get', path: '/service-desk/numbers/:space/cases', summary: "The cases behind one number of a desk, what went wrong first, each with what may explain it. Whose each case was is told only to whoever runs the desk, and one person's own number only to them and to whoever runs the desk. Someone who only reads the numbers is told the customer and how it went, never the ticket", tag: 'service desk', query: ['what', 'who', 'customer', 'before', 'all'], auth: 'user', responses: { '200': '{ title, rule, cases: [{ id, title, href, line, good, why, who }], total, good }', '400': 'no such number' } });
  app.get('/service-desk/numbers/:space/cases', async (c) => {
    const p = principal(c);
    const what = c.req.query('what') as What;
    if (!WHATS.includes(what)) throw badRequest(`what is one of ${WHATS.join(', ')}`);
    const { desks, before } = await looked(c);
    return c.json(await casesOf(ctx, p, desks, { what, who: c.req.query('who') || undefined, customer: c.req.query('customer') || undefined, before }));
  });
  reg.add({ method: 'get', path: '/service-desk/numbers/:space/person/:person', summary: 'How one person worked a desk over thirty days (VAN-3094), beside the middle of everyone who works it, with what to have in mind before a talk about it. Only that person and whoever runs the desk', tag: 'service desk', query: ['before'], auth: 'user', responses: { '200': '{ rows: [{ what, label, line, mine, tone, desk, see }], judge, ask, well, middle }', '404': 'not the caller, and the caller does not run the desk' } });
  app.get('/service-desk/numbers/:space/person/:person', async (c) => {
    const p = principal(c);
    const { desk, who: person } = await personOn(ctx, p, c.req.param('space'), c.req.param('person'));
    return c.json(await personNumbersOf(ctx, p, desk, person.id, person.name.split(' ')[0]!, beforeOf(c.req.query('before'))));
  });
  reg.add({ method: 'put', path: '/service-desk/note', summary: "Keep the caller's own note for their next talk with someone who works a desk, or with no text take it away. Only that person and whoever runs the desk", tag: 'service desk', body: { desk: "the slug of the desk's space", who: "the person's id", text: 'the note' }, auth: 'user', responses: { '204': 'kept' } });
  app.put('/service-desk/note', async (c) => {
    await keepNote(ctx, principal(c), await body(c, NoteBody));
    return c.body(null, 204);
  });
  reg.add({ method: 'put', path: '/service-desk/monthly', summary: "Have the numbers of every desk the caller stands on sent to them by email on the first of each month, or no more", tag: 'service desk', body: { on: 'true or false' }, auth: 'user', responses: { '204': 'kept' } });
  app.put('/service-desk/monthly', async (c) => {
    await setMonthly(ctx, principal(c), (await body(c, MonthlyBody)).on);
    return c.body(null, 204);
  });

  reg.add({ method: 'post', path: '/service-desk/called', summary: 'Say that the caller phoned whoever asked and nobody answered, on a ticket whose desk calls before it closes (VAN-3223). The team reads it, the ticket waits once more, and closes by itself when nobody answers', tag: 'service desk', body: { ticket: "the ticket's key" }, auth: 'user', responses: { '200': '{ key, line, until }', '400': 'the ticket does not wait for a call' } });
  app.post('/service-desk/called', async (c) => c.json(await calledInVain(ctx, principal(c), (await body(c, CalledBody)).ticket, idempotencyKey(c))));

  reg.add({ method: 'post', path: '/service-desk/step', summary: "Work a ticket by the steps of its desk's Playbook (VAN-3223): with a step, tick it as done, or with done: false take the tick back; with no step, pick the list the ticket follows. The ticket's history keeps who did it and when. When the next step is for later, the ticket comes back for it by itself. Only people who work the desk", tag: 'service desk', body: { ticket: "the ticket's key", play: "the list's id", step: "the step's id (optional)", done: 'false takes a tick back (optional)', said: 'what they answered, which a step that asks something needs (optional)' }, auth: 'user', responses: { '200': '{ key, line }', '404': 'the Playbook has no such list or step any more' } });
  app.post('/service-desk/step', async (c) => {
    const done = await press(ctx, principal(c), await body(c, PressBody), idempotencyKey(c));
    return c.json({ key: done.key, line: done.line });
  });

  reg.add({ method: 'post', path: '/service-desk/draft', summary: "The reply Sprout has for a ticket the caller opened: from the next step of its list once the customer wrote, or to ask a quiet customer again. `{when}` in it stands for when the desk writes again. While what it was written from holds, it is the same words with no model call; else Sprout writes it in a few seconds, metered to the person, and GET with the ask reads it. Nothing is sent. A person's own ask only", tag: 'service desk', body: { ticket: "the ticket's key" }, auth: 'user', responses: { '200': 'said and at, or ask: the write to wait on', '404': 'no reply is ready to write, or this hub has no Sprout' } });
  app.post('/service-desk/draft', async (c) => c.json(await askDraft(ctx, principal(c), (await body(c, DraftBody)).ticket)));
  reg.add({ method: 'get', path: '/service-desk/draft', summary: 'How one write of a reply stands. It never calls a model', tag: 'service desk', query: ['ticket', 'ask'], auth: 'user', responses: { '200': 'said and at, or ask while it is written, or failed' } });
  app.get('/service-desk/draft', async (c) => c.json(await draftOn(ctx, principal(c), c.req.query('ticket') ?? '', c.req.query('ask') ?? '')));

  reg.add({ method: 'get', path: '/playbook/:space/plays', summary: 'The lists of steps a space keeps for what comes in again and again (VAN-3223), each with the types of request it is for', tag: 'service desk', auth: 'user', responses: { '200': '{ plays: [{ id, title, types, steps }] }' } });
  app.get('/playbook/:space/plays', async (c) => {
    const p = principal(c);
    const place = await placeOf(ctx, p, c.req.param('space'));
    return c.json({ plays: (await playsIn(ctx.dbRead, p.orgId, place.id)).map(({ by: _, at: __, ...play }) => play) });
  });
  reg.add({ method: 'post', path: '/playbook/:space/plays', summary: "Write a list of steps into a space's Playbook: every open ticket it fits shows it from now on. The people who run the desk, and the space's owner", tag: 'service desk', body: PLAY_WORDS, auth: 'user', responses: { '201': '{ id, title, types, steps }' } });
  app.post('/playbook/:space/plays', async (c) => {
    const p = principal(c);
    const { new: line, why, ...play } = await body(c, PlaySent);
    return c.json(await savePlay(ctx, p, who(p), await placeOf(ctx, p, c.req.param('space')), undefined, play, toldBy({ new: line, why })), 201);
  });
  reg.add({ method: 'put', path: '/playbook/:space/plays/:play', summary: 'Change a list of steps: the tickets open now show it as it reads from now on, and keep the steps that were done. A step keeps its tick by its id', tag: 'service desk', body: PLAY_WORDS, auth: 'user', responses: { '200': '{ id, title, types, steps }' } });
  app.put('/playbook/:space/plays/:play', async (c) => {
    const p = principal(c);
    const { new: line, why, ...play } = await body(c, PlaySent);
    return c.json(await savePlay(ctx, p, who(p), await placeOf(ctx, p, c.req.param('space')), c.req.param('play'), play, toldBy({ new: line, why })));
  });
  reg.add({ method: 'delete', path: '/playbook/:space/plays/:play', summary: 'Take a list of steps out of a Playbook. A ticket that followed it keeps the steps that were done, and the people on the desk read that it is gone', tag: 'service desk', auth: 'user', responses: { '204': 'it is out' } });
  app.delete('/playbook/:space/plays/:play', async (c) => {
    const p = principal(c);
    await dropPlay(ctx, p, who(p), await placeOf(ctx, p, c.req.param('space')), c.req.param('play'));
    return c.body(null, 204);
  });

  reg.add({ method: 'post', path: '/playbook/:space/read', summary: "Say that the caller read what is new in a space's Playbook (VAN-3223), so those lines leave their Desk and whoever runs the desk sees who knows", tag: 'service desk', body: { ids: 'the lines, by id' }, auth: 'user', responses: { '204': 'kept' } });
  app.post('/playbook/:space/read', async (c) => {
    const p = principal(c);
    const { ids } = await body(c, ReadBody);
    await gotIt(ctx.db, p.userId, await placeOf(ctx, p, c.req.param('space')), ids);
    return c.body(null, 204);
  });

  reg.add({ method: 'get', path: '/playbook/:space/:question/changes', summary: "What an answer to a question of a space's Playbook would change on its desk today, in a sentence or two, before anyone gives it (VAN-3223): `answer` is the answer as JSON, { pick: [choice ids], with: { detail: value } }. Only whoever decides it reads it", tag: 'service desk', query: ['answer'], auth: 'user', responses: { '200': '{ changes }' } });
  app.get('/playbook/:space/:question/changes', async (c) => {
    const p = principal(c);
    const place = await placeOf(ctx, p, c.req.param('space'));
    const { q, answer } = await checkedAnswer(ctx, place, c.req.param('question'), answerIn(c.req.query('answer')));
    if (!mayDecide(place, q)) throw forbidden('only whoever decides this reads what it would change');
    return c.json({ changes: place.desk ? await changesOf(ctx.dbRead, p.orgId, place.id, q.id, answer) : '' });
  });

  reg.add({ method: 'put', path: '/playbook/:space/:question', summary: "Decide a question of a space's Playbook (VAN-3223): its desk works by the answer from now on. The people who run the desk decide, with the space's owner; who may ask is the owner's alone. An answer that is a setting of the space writes that setting. Each person on the desk reads the line that says what is new", tag: 'service desk', body: { pick: 'the ids of the choices', with: 'each detail by its id (optional; a detail left out takes its usual value)', ...TELL_WORDS }, auth: 'user', responses: { '200': '{ question }' } });
  app.put('/playbook/:space/:question', async (c) => {
    const p = principal(c);
    const question = c.req.param('question');
    const { pick, with: details, new: line, why } = await body(c, DecideBody);
    await decide(ctx, p, who(p), await placeOf(ctx, p, c.req.param('space')), question, { pick, with: details }, toldBy({ new: line, why }));
    return c.json({ question });
  });

  return app;
}

/** An answer sent in an address. */
function answerIn(raw: string | undefined): z.infer<typeof AnswerBody> {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? '');
  } catch {
    throw badRequest('answer is JSON: { pick: [choice ids], with: { detail: value } }');
  }
  const a = AnswerBody.safeParse(value);
  if (!a.success) throw badRequest('answer is { pick: [choice ids], with: { detail: value } }');
  return a.data;
}
