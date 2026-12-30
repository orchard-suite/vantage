/**
 * Sprout's routes (VANR-316): its page, a person's conversations, each
 * one's stream, and what the chat sends on it. Every route reads only the caller's own
 * conversations (VAN-5027): an admin viewing the hub as someone else is
 * refused, and a conversation that is someone else's answers as missing.
 * The stream sends every event after the last one the reader holds (the
 * SSE id it reconnects with, or `after`), then each new one as it is written.
 */
import { askedIn } from './asked.ts';
import { SPROUT_ABOUT_API, type AskedChat } from './thing-chat-shape.ts';
import { askedAt, chatOn } from './thing-chat.ts';
import { chiefNews } from './chief-news.ts';
import { chiefToday } from './chief.ts';
import { CHATS, CHIEF, THIS } from './chat-text.ts';
import { callRows, ROWS_CALLS, rowsWorkbook, saveRows } from './tool-rows.ts';
import { OFFICE_TYPES } from '../files/file-model.ts';
import { heldTemplate, usableTemplates } from '../templates/usable.ts';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { Live } from '../live.ts';
import { HttpError } from '../http.ts';
import { body } from '../api/common.ts';
import { createRateLimiter } from '../ratelimit.ts';
import { setOrgSetting } from '../org-settings.ts';
import { DEFAULT_RETENTION_DAYS, RETENTION_KEY, retentionDays } from './retention.ts';
import { usd } from '../revise/prices.ts';
import { ATTACHMENT_MAX_BYTES, ATTACHMENTS_PER_MESSAGE, EFFORTS, MESSAGE_MAX_CHARS, trimMessageText, SPROUT_API, SPROUT_HOSTS_API, SPROUT_MODELS_API, SPROUT_PAGE, SPROUT_PERSONAS_API, SPROUT_SEARCH_API, STREAM_EVENT, PAGE_ACTS, PAGE_LIMITS, RATINGS, type ConversationEvent, type SproutHosts, type ConversationSummary, type About, type Effort, type PageRef, type Send, type SproutAttachment, type SproutModels, type SproutPersonas } from './contract.ts';
import { siteIcon } from './site-icons.ts';
import { forgetAttachments, holdsAttachments, keepAttachment, readAttachment } from './attachments.ts';
import { bodyLimit } from 'hono/body-limit';
import { sendPage, type PageModel } from '../web/app-page.ts';
import { chatsOn, sproutSettings } from './settings.ts';
import { fillFromDirectory } from './admin/person.ts';
import { knownZone } from '../prefs/model.ts';
import { settleAct } from './acts.ts';
import { openedFrom } from './about.ts';
import { tellName } from './hosted-names.ts';
import { defaultPlace, keptPicks, mayRun, placeIfAny, startConversation } from './start.ts';
import { cannot, PICKED_AT_START, type Ability } from './abilities.ts';
import { pickModel } from './model-pick.ts';
import { forkConversation, rewindTo } from './rewind.ts';
import { rate } from './corrections.ts';
import { dropCut, resumeLater, resumeTurn } from './resume.ts';
import { ChangeSchema, changePlace } from './list.ts';
import { searchConversations } from './search.ts';
import { keepingLine, recordsSettings } from './records.ts';
import { today } from './day.ts';
import type { SproutChats } from './chats.ts';
import { readModels, type ListModels } from './models.ts';
import { markedSummaries, markedSummary } from './marks.ts';
import { keptIn, moveTo } from './space.ts';
import { aheadQueued, append, createConversation, deleteConversations, drawnPage, dropQueued, editQueued, enqueue, eventsAfter, listConversations, ownConversation, summaryOf, waitingAsk, type ConversationRow, type Owner } from './store.ts';
import { injectHtmlPageBootstrap, PAGE_POLICY } from './page.ts';
import { requireRoom } from '../roles.ts';
import { calledIn, openPersonas } from './persona-follow.ts';
import { endHosted } from './hosted.ts';
import { canAt, hostsOf, MACHINE_MAX, personOf, SHARED_HOST, sharedCan, sharedHost } from './hosts.ts';
import { fromAdmin, joinedConversation } from './join.ts';
import type { Principal } from '../auth/principal.ts';
import { PERSONA_NAME } from './personas.ts';
import { audit } from '../audit.ts';
import { who } from '../api/common.ts';
import { putSecret } from '../secrets.ts';
import { NOTE_MAX_LENGTH } from '../page-comments/contract.ts';
import { undoTuned } from '../cards/text.ts';
import { changeOn } from '../voice/uses.ts';
import { sendComments } from '../page-comments/send.ts';
import { goesOn } from './goes-on.ts';
import { dropOffer, offerFacts, pressOffer } from './offer.ts';
import { hubPolicy } from '../hub-settings.ts';
import { overrides } from '../roles.ts';
import { readPoints } from '../go/acts.ts';
import { eventStream, follower } from '../web/event-stream.ts';

/** Events one read of the history sends at most before it reads again. */
const PAGE = 500;
/** Sends per person per minute: typing fast and answering asks fits well inside it. */
const SEND_LIMIT = { requests: 120, windowMs: 60_000 };

/** The page a message was written from is what Sprout reads beside the words: one too long is cut to what it may hold, never a reason to refuse the message. */
const clip = (most: number) => z.string().transform((s) => s.slice(0, most));
const most = <T extends z.ZodType>(of: T, n: number) => z.array(of).transform((a) => a.slice(0, n));
const Words = clip(PAGE_LIMITS.words);
const Page = z.object({
  href: z.string().min(1).transform((s) => s.slice(0, 2000)),
  title: clip(300),
  things: most(z.object({ kind: clip(40), title: Words, address: Words.optional() }), PAGE_LIMITS.things).optional(),
  selected: clip(PAGE_LIMITS.selected).optional(),
  acts: most(z.object({ act: z.enum(PAGE_ACTS), says: Words, targets: most(Words, PAGE_LIMITS.targets).optional() }), PAGE_LIMITS.acts).optional(),
}) satisfies z.ZodType<PageRef, unknown>;
const Text = z.string().transform(trimMessageText).pipe(z.string().min(1).max(MESSAGE_MAX_CHARS));
const Attachment = z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(200), mimeType: z.string().min(1).max(100), size: z.number().int().positive() }) satisfies z.ZodType<SproutAttachment>;
/** What a door outside the hub handed in, read as a link's inputs are (VAN-5076). */
const Points = z.unknown().transform((v, c) => {
  const read = readPoints(v);
  if (read.ok) return read.points;
  c.addIssue({ code: 'custom', message: read.why });
  return z.NEVER;
});
/** A message's words, which may be empty when files or points go with them. */
const SendText = z.string().transform(trimMessageText).pipe(z.string().max(MESSAGE_MAX_CHARS));

export const SendSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('send'), text: SendText, page: Page.optional(), zone: z.string().max(64).optional(), now: z.boolean().optional(), fresh: z.boolean().optional(), attachments: z.array(Attachment).max(ATTACHMENTS_PER_MESSAGE).optional(), points: Points.optional() })
    .refine((s) => s.text.length > 0 || (s.attachments?.length ?? 0) > 0 || s.points !== undefined, { message: 'a message needs words, a file, or a thing it points at', path: ['text'] }),
  z.object({ type: z.literal('comments'), page: z.string().min(1).max(2000).regex(/^\/(?!\/)/), note: z.string().max(NOTE_MAX_LENGTH).optional(), zone: z.string().max(64).optional() }).strict(),
  z.object({ type: z.literal('stop') }),
  z.object({ type: z.literal('answer'), ask: z.string().min(1).max(200), answer: z.object({ answers: z.record(z.string().max(500), z.string().max(2000)).optional(), allow: z.boolean().optional(), note: z.string().max(2000).optional() }) }),
  z.object({ type: z.literal('act'), act: z.string().min(1).max(100), send: z.boolean() }),
  z.object({ type: z.literal('offer'), offer: z.string().min(1).max(100), start: z.object({ title: z.string().max(400), done: z.array(z.string().max(400)).max(20), brief: z.string().max(8000).optional(), template: z.string().max(200), usd: z.number(), place: z.string().max(400) }).nullable() }),
  z.object({ type: z.literal('voice'), act: z.string().min(1).max(100), to: z.string().max(100) }),
  z.object({ type: z.literal('tuned.undo'), version: z.number().int().positive() }),
  z.object({ type: z.literal('queue.edit'), id: z.string().min(1).max(100), text: Text }),
  z.object({ type: z.literal('queue.drop'), id: z.string().min(1).max(100) }),
  z.object({ type: z.literal('queue.now'), id: z.string().min(1).max(100) }),
  z.object({ type: z.literal('resume'), turn: z.string().min(1).max(100).optional() }),
  z.object({ type: z.literal('resume.later'), turn: z.string().min(1).max(100), on: z.boolean() }),
  z.object({ type: z.literal('resume.drop'), turn: z.string().min(1).max(100) }),
  z.object({ type: z.literal('rate'), turn: z.string().min(1).max(100), rating: z.enum(RATINGS).nullable() }),
  z.object({ type: z.literal('rewind'), message: z.string().min(1).max(100) }),
  z.object({ type: z.literal('model'), model: z.string().max(100) }),
  z.object({ type: z.literal('persona'), persona: z.string().regex(PERSONA_NAME) }),
  z.object({ type: z.literal('effort'), effort: z.enum(EFFORTS as [Effort, ...Effort[]]).nullable() }),
]) satisfies z.ZodType<Send>;

const About = z.union([z.object({ item: z.string().min(1).max(100), step: z.literal(true).optional() }), z.object({ run: z.string().min(1).max(200) }), z.object({ thing: z.string().min(1).max(600) })]);
const NewSchema = z
  .object({ model: z.string().max(100).optional(), effort: z.enum(EFFORTS as [Effort, ...Effort[]]).optional(), persona: z.string().regex(PERSONA_NAME).optional(), about: About.optional(), today: z.literal(true).optional(), zone: z.string().max(64).optional(), host: z.string().trim().min(1).max(MACHINE_MAX).optional(), template: z.string().trim().min(1).max(200).optional(), space: z.string().trim().min(1).max(200).optional(), say: z.object({ text: Text, page: Page.optional() }).optional() })
  .refine((n) => !(n.today && n.about), { message: "a thing opened from a card is a conversation of its own, not today's", path: ['today'] })
  .refine((n) => !(n.host && n.today), { message: "a conversation on a machine of your own is a new one, not today's", path: ['host'] })
  .refine((n) => !(n.space && (n.today || n.about)), { message: "today's conversation goes in no space, and one on a thing is in that thing's", path: ['space'] })
  .refine((n) => !(n.say && (n.today || n.about)), { message: 'a chat that starts with words is a new one of its own', path: ['say'] });
/** The picks a conversation takes before its first message and keeps from then on (abilities.ts). */
const PICKS: ReadonlySet<Send['type']> = new Set(['model', 'effort', 'persona']);
/** The ability a send asks of its conversation's place, if any (abilities.ts). */
function needs(s: Send): Ability | undefined {
  if (s.type === 'send') return s.attachments?.length ? 'files' : undefined;
  if (s.type === 'rewind' || s.type === 'resume') return 'rewind';
  return s.type === 'model' || s.type === 'effort' || s.type === 'persona' ? s.type : undefined;
}
const ForkSchema = z.object({ turn: z.string().min(1).max(100), side: z.boolean().optional() });
const DeleteSchema = z.object({ ids: z.array(z.string().min(1).max(100)).max(500).optional() });
const RetentionSchema = z.object({ days: z.number().int().min(1).max(3650) });
const RowsCalls = z.array(z.string().min(1).max(200)).min(1).max(ROWS_CALLS);

/** The caller as the owner of conversations: a person acting as themself, never an admin viewing as them. */
function owner(c: Context<HubEnv>): Owner {
  const p = person(c);
  return { orgId: p.orgId, userId: p.userId };
}

/** The caller as a person who may join a run: its own person, or an admin of its item's space. */
function person(c: Context<HubEnv>): Principal {
  const p = c.get('principal');
  if (!p) throw new HttpError(401, 'sign in to talk to Sprout');
  if (p.viewAs) throw new HttpError(403, "a person's conversations are their own; viewing as them does not open them");
  if (p.connector || p.module || p.mirror) throw new HttpError(403, 'conversations belong to people');
  return p;
}

export function sproutRoutes(ctx: AppContext, chats: SproutChats, conversations: Live, lists: Live, list?: ListModels): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const models = readModels(ctx, list);
  const sends = createRateLimiter(SEND_LIMIT.requests, SEND_LIMIT.windowMs);
  const wake = (id: string): void => void chats.wake(id).catch((err: unknown) => ctx.log.error('sprout.wake.failed', { conversationId: id, error: err }));
  // The person's own words to a run also say that it goes on; an admin who joined speaks for no budget of theirs.
  const onward = async (p: Principal, row: ConversationRow): Promise<void> => {
    if (row.user_id === p.userId) await goesOn(ctx, p, row);
    wake(row.id);
  };
  // Sprout opens over the app: beneath it is what the conversation is about, or the Desk.
  const page = async (orgId: string, conversation?: ConversationSummary, about?: About): Promise<PageModel> => ({
    title: conversation?.title || 'Sprout',
    place: { kind: 'other' },
    crumbs: [{ label: 'Sprout' }],
    over: about ? { label: about.title.charAt(0).toUpperCase() + about.title.slice(1), href: about.href } : { label: 'Today', href: '/' },
    view: { kind: 'sprout', configured: chatsOn(await sproutSettings(ctx.db, orgId)), keeping: keepingLine(await recordsSettings(ctx.db, orgId), await retentionDays(ctx, orgId)), ...(conversation ? { conversation } : {}) },
  });

  // The page: the new chat, and one conversation by its id.
  app.get(SPROUT_PAGE, async (c) => {
    return sendPage(ctx, c, await page(owner(c).orgId));
  });

  app.get(`${SPROUT_PAGE}/:id`, async (c) => {
    const { row } = await joinedConversation(ctx, person(c), c.req.param('id'));
    return sendPage(ctx, c, await page(row.org_id, await markedSummary(ctx, c.get('principal')!, row), await openedFrom(ctx.db, row.id)));
  });

  // A chat's address as text, opened as a page: an agent links the address it read (chat-text.ts), and a link always leads there.
  app.get(`/${CHATS}/:name?`, async (c) => {
    const name = c.req.param('name');
    const id = name === CHIEF ? (await chiefToday(ctx, owner(c)))?.id : name === THIS ? undefined : name;
    return c.redirect(id ? `${SPROUT_PAGE}/${encodeURIComponent(id)}` : SPROUT_PAGE);
  });

  // The models a person may pick, the one a conversation that picked none answers with, and whether Claude answered; `fresh` asks again now.
  app.get(SPROUT_MODELS_API, async (c) => {
    const o = owner(c);
    const p = c.get('principal')!;
    const [{ models: list, reach }, place] = await Promise.all([models(c.req.query('fresh') === '1'), placeIfAny(ctx, p, o)]);
    const [picked, { modelsOff }] = await Promise.all([pickModel(ctx, p, { template: place?.template?.name }), sproutSettings(ctx.db, p.orgId)]);
    return c.json({ models: modelsOff.size ? list.filter((m) => !modelsOff.has(m.value)) : list, default: picked.model, ...(picked.locked ? { locked: true } : {}), reach } satisfies SproutModels);
  });

  // Where a new conversation may run: the machines the person named, and, where the hub runs the shared host, each agent template they hold.
  app.get(SPROUT_HOSTS_API, async (c) => {
    const o = owner(c);
    const usable = (await sharedHost(ctx.db, o.orgId)) ? await usableTemplates(ctx, c.get('principal')!) : undefined;
    const sprout = usable ? (await sproutSettings(ctx.db, o.orgId)).hostTemplate : undefined;
    // Where a chat that names no place goes, so the new chat shows it and offers only what runs there; one the hub cannot settle now is left out, never a reason to withhold the list.
    const place = await defaultPlace(ctx, c.get('principal')!, o).catch((err: unknown) => {
      if (err instanceof HttpError) return err;
      throw err;
    });
    return c.json({ hosts: await hostsOf(ctx.db, o), ...(usable ? { shared: { can: await sharedCan(ctx.db, o.orgId) } } : {}), ...(place instanceof HttpError ? (place.status === 409 ? { off: place.message } : {}) : { default: { host: place.host, ...(place.template ? { template: place.template.name } : {}) } }), ...(usable ? { templates: usable.map((t) => ({ name: t.name, title: t.title, ...(t.name === sprout ? { sprout: true as const } : {}) })) } : {}) } satisfies SproutHosts);
  });

  app.get(SPROUT_PERSONAS_API, async (c) => {
    owner(c);
    const { names, follows, called } = await openPersonas(ctx, c.get('principal')!);
    return c.json({ personas: names, follows, called } satisfies SproutPersonas);
  });

  app.get(SPROUT_SEARCH_API, async (c) => c.json({ matches: await searchConversations(ctx.db, owner(c), (c.req.query('q') ?? '').slice(0, 200)) }));

  // The person's one conversation on a thing, as Ask Sprout is pressed on it: its name, and the conversation once there is one (VAN-5021 point 7).
  app.get(SPROUT_ABOUT_API, async (c) => {
    const [o, p] = [owner(c), c.get('principal')!];
    const thing = await askedAt(ctx, p, (c.req.query('address') ?? '').slice(0, 600));
    const row = thing && (await chatOn(ctx.db, o, thing));
    return c.json({ ...(thing ? { title: thing.title } : {}), ...(row ? { conversation: await markedSummary(ctx, p, row) } : {}) } satisfies AskedChat);
  });

  app.get(SPROUT_API, async (c) => {
    const o = owner(c);
    const rows = await listConversations(ctx.db, o, 200);
    return c.json({ configured: chatsOn(await sproutSettings(ctx.db, o.orgId)), conversations: await markedSummaries(ctx, c.get('principal')!, rows) });
  });

  app.post(SPROUT_API, async (c) => {
    const o = owner(c);
    const input = await body(c, NewSchema);
    // What the directory knows of a person who never set up Your Sprout is there from their first chat.
    await fillFromDirectory(ctx, o.orgId, o.userId);
    // The person's conversation for today: found, or made by their first message of the day (VAN-5042 point 5).
    if (input.today) {
      // Where the estate runs every conversation on its own template, the day's runs there too (ORC-0080).
      const place = await defaultPlace(ctx, c.get('principal')!, o);
      const { model: pick, events: picked } = await keptPicks(ctx, c.get('principal')!, o, place.host, input);
      const { model } = await pickModel(ctx, c.get('principal')!, { pick, template: place.template?.name });
      const { row, made } = await today(ctx, o, model, input.zone, { host: place.host, ...(place.template ? { template: place.template.name } : {}) });
      // A day found again keeps the picks it began with.
      if (made && picked.length) await append(ctx.db, row.id, picked);
      if (made) {
        ctx.log.info('sprout.conversation.new', { conversationId: row.id, userId: o.userId, day: row.day });
        ctx.metrics.sproutOpened.add(1, { from: 'day' });
      }
      return c.json(summaryOf(made && picked.length ? await ownConversation(ctx.db, o, row.id) : row), made ? 201 : 200);
    }
    const p = c.get('principal')!;
    if (input.say && !sends.allow(p.userId)) throw new HttpError(429, 'too many messages; wait a moment');
    // A template runs only for a person who holds it, as the hub says now (ORC-0077 point 13, ORC-2008).
    const template = input.template !== undefined ? await heldTemplate(ctx, p, input.template) : undefined;
    const space = input.space !== undefined ? await keptIn(ctx, p, input.space) : undefined;
    const { row, again } = await startConversation(ctx, p, o, { model: input.model, ...(input.about ? { about: input.about } : {}), ...(input.host !== undefined ? { host: input.host } : {}), ...(template ? { template } : {}), ...(space ? { space } : {}), ...(input.zone && knownZone(input.zone) ? { zone: input.zone } : {}), effort: input.effort, persona: input.persona, say: input.say });
    if (input.say) wake(row.id);
    return c.json(await markedSummary(ctx, p, row), again ? 200 : 201);
  });

  app.delete(SPROUT_API, async (c) => {
    const o = owner(c);
    const input = await body(c, DeleteSchema);
    await endHosted(ctx.db, o, input.ids);
    const { removed, hidden } = await deleteConversations(ctx.db, o, input.ids);
    await forgetAttachments(ctx.blob, removed);
    ctx.log.info('sprout.conversation.deleted', { userId: o.userId, count: removed.length + hidden.length, kept: hidden.length, all: input.ids === undefined });
    return c.json({ deleted: removed.length + hidden.length });
  });

  app.get(`${SPROUT_API}/:id`, async (c) => c.json(await markedSummary(ctx, c.get('principal')!, (await joinedConversation(ctx, person(c), c.req.param('id'))).row)));

  app.patch(`${SPROUT_API}/:id`, async (c) => {
    const o = owner(c);
    const row = await ownConversation(ctx.db, o, c.req.param('id'));
    const { title, space, ...place } = await body(c, ChangeSchema);
    if (space !== undefined) await moveTo(ctx, c.get('principal')!, row, space);
    if (title !== undefined) await append(ctx.db, row.id, [{ kind: 'titled', title }]).then(() => tellName(ctx, row.id));
    await changePlace(ctx.db, o, row.id, place);
    return c.json(await markedSummary(ctx, c.get('principal')!, await ownConversation(ctx.db, o, row.id)));
  });

  app.delete(`${SPROUT_API}/:id`, async (c) => {
    const o = owner(c);
    const row = await ownConversation(ctx.db, o, c.req.param('id'));
    await chats.control(row.id, { kind: 'stop' });
    await endHosted(ctx.db, o, [row.id]);
    const { removed } = await deleteConversations(ctx.db, o, [row.id]);
    await forgetAttachments(ctx.blob, removed);
    ctx.log.info('sprout.conversation.deleted', { userId: o.userId, count: 1, kept: removed.length ? 0 : 1, all: false });
    return c.json({ deleted: 1 });
  });

  // A copy of the conversation up to the end of one of its turns, which goes on from there on its own.
  app.post(`${SPROUT_API}/:id/fork`, async (c) => {
    const o = owner(c);
    const source = await ownConversation(ctx.db, o, c.req.param('id'));
    const input = await body(c, ForkSchema);
    if (!(await canAt(ctx.db, o, source.host)).includes('fork')) throw new HttpError(409, cannot(source.host, 'fork'));
    const fork = await forkConversation(ctx, o, source, input.turn, input.side === true);
    ctx.log.info('sprout.conversation.forked', { conversationId: fork.id, from: source.id, userId: o.userId, side: input.side === true });
    return c.json(await markedSummary(ctx, c.get('principal')!, await ownConversation(ctx.db, o, fork.id)), 201);
  });

  // The history after a place, as one page of JSON: for a reader that is not a browser.
  app.get(`${SPROUT_API}/:id/history`, async (c) => {
    const { row } = await joinedConversation(ctx, person(c), c.req.param('id'));
    const after = placeOf(c.req.query('after'));
    const events = await eventsAfter(ctx.db, row.id, after, PAGE);
    const last = events.at(-1)?.seq ?? after;
    return c.json({ events, ...(last < Number(row.seq) ? { more: `${SPROUT_API}/${row.id}/history?after=${last}` } : {}) });
  });

  // A secret Sprout asked for, typed into its private card: it goes to the sealed store under the name Sprout gave, and Sprout hears only that it was saved.
  app.post(`${SPROUT_API}/:id/secret`, async (c) => {
    const o = owner(c);
    const p = requireRoom(c.get('principal'), 'keys', 'act');
    if (p.via === 'token' || p.via === 'issuer') throw new HttpError(403, 'only the person, signed in, types a secret into its card');
    const row = await ownConversation(ctx.db, o, c.req.param('id'));
    const s = await body(c, z.object({ ask: z.string().min(1).max(200), value: z.string().min(1).max(100_000) }).strict());
    const ask = await waitingAsk(ctx.db, row.id, s.ask);
    if (ask?.kind !== 'secret') throw new HttpError(409, 'Sprout no longer waits for that secret');
    await putSecret(ctx.db, ctx.config.SECRETS_KEY, p.orgId, ask.name, s.value);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'secret.put', surface: p.surface, target: `secret:${ask.name}`, details: { bytes: s.value.length, conversation: row.id } });
    await chats.control(row.id, { kind: 'answer', ask: s.ask, answer: { saved: true } });
    return c.json({ ok: true }, 202);
  });

  // A file to send with a message, as multipart/form-data with one `file` part: kept under the conversation, and answered with what the send names.
  app.post(
    `${SPROUT_API}/:id/attachments`,
    bodyLimit({
      maxSize: Math.max(...Object.values(ATTACHMENT_MAX_BYTES)) + 64 * 1024,
      onError: () => {
        throw new HttpError(413, 'that file is too large to send');
      },
    }),
    async (c) => {
      const o = owner(c);
      const row = await ownConversation(ctx.db, o, c.req.param('id'));
      if (!sends.allow(o.userId)) throw new HttpError(429, 'too many messages; wait a moment');
      const form = await c.req.parseBody().catch(() => undefined);
      const file = form?.['file'];
      if (!(file instanceof File)) throw new HttpError(400, 'send multipart/form-data with one file part');
      const kept = await keepAttachment(ctx.blob, row.id, file.name, file.type, new Uint8Array(await file.arrayBuffer()));
      ctx.log.info('sprout.attachment.kept', { conversationId: row.id, type: kept.mimeType, bytes: kept.size });
      return c.json(kept, 201);
    },
  );

  // Every question the conversation put before its person, as it stands now (VAN-3142 point 4): its card while it is open, and its answer after.
  app.get(`${SPROUT_API}/:id/questions`, async (c) => {
    const p = person(c);
    const row = await ownConversation(ctx.db, owner(c), c.req.param('id'));
    return c.json({ questions: await askedIn(ctx, p, row.id) });
  });

  // What a card that offers work says beside it, read now: the limits a start would wait on move while the card is open.
  app.get(`${SPROUT_API}/:id/offer`, async (c) => {
    const p = person(c);
    const row = await ownConversation(ctx.db, owner(c), c.req.param('id'));
    return c.json(await offerFacts(ctx, p, row.id));
  });

  // What a chief of staff's conversation has for its person, for the dock's menu, which shows it unopened.
  app.get(`${SPROUT_API}/:id/news`, async (c) => {
    const p = person(c);
    const row = await ownConversation(ctx.db, owner(c), c.req.param('id'));
    return c.json(await chiefNews(ctx, p, row.id));
  });

  // A file sent on the conversation, for its thumbnail and its preview. Served only as the kind it was kept as, never sniffed.
  app.get(`${SPROUT_API}/:id/attachments/:file`, async (c) => {
    const row = await ownConversation(ctx.db, owner(c), c.req.param('id'));
    const file = await readAttachment(ctx.blob, row.id, c.req.param('file'));
    if (!file) throw new HttpError(404, 'no such file on this conversation');
    return new Response(file.bytes.slice(), {
      headers: {
        'content-type': file.type,
        'content-disposition': file.kind === 'image' ? 'inline' : 'attachment',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox",
        'cache-control': 'private, max-age=31536000, immutable',
      },
    });
  });

  // The icon of a site this conversation read a page of, which the hub fetched and keeps (site-icons.ts).
  app.get(`${SPROUT_API}/:id/site-icons/:host`, async (c) => {
    const { row } = await joinedConversation(ctx, person(c), c.req.param('id'));
    const icon = await siteIcon(ctx, row.id, c.req.param('host').toLowerCase());
    if (!icon) throw new HttpError(404, 'no icon is kept for this site');
    return new Response(icon.bytes.slice(), {
      headers: { 'content-type': icon.type, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'cache-control': 'private, max-age=604800' },
    });
  });

  // The rows a conversation's live cards answered, as one Excel file, a sheet for each call named (ORC-0085), to download or to save into the person's own files.
  app.get(`${SPROUT_API}/:id/rows.xlsx`, async (c) => {
    const { row } = await joinedConversation(ctx, person(c), c.req.param('id'));
    const { name, bytes } = rowsWorkbook(await callRows(ctx.db, row.id, RowsCalls.parse(c.req.queries('call') ?? [])), row.title);
    return new Response(bytes.slice(), {
      headers: { 'content-type': OFFICE_TYPES.excel.type, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
    });
  });
  app.post(`${SPROUT_API}/:id/rows/save`, async (c) => {
    const p = person(c);
    const { row } = await joinedConversation(ctx, p, c.req.param('id'));
    const { calls } = await body(c, z.strictObject({ calls: RowsCalls }));
    const { name, bytes } = rowsWorkbook(await callRows(ctx.db, row.id, calls), row.title);
    const file = await saveRows(ctx, p, name, bytes);
    return c.json({ name: file.name, ...(file.open ? { open: file.open } : {}) });
  });

  // A page Sprout drew, from the call that drew it, under its own policy: sandboxed, and reaching nothing outside itself.
  app.get(`${SPROUT_API}/:id/pages/:call`, async (c) => {
    const row = await ownConversation(ctx.db, owner(c), c.req.param('id'));
    const html = await drawnPage(ctx.db, row.id, c.req.param('call'));
    if (html === undefined) throw new HttpError(404, 'no such page on this conversation');
    return new Response(injectHtmlPageBootstrap(html), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PAGE_POLICY, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable' },
    });
  });

  app.post(`${SPROUT_API}/:id/send`, async (c) => {
    const p = person(c);
    const { row, admin } = await joinedConversation(ctx, p, c.req.param('id'));
    // The conversation's person: their machine runs it, and their allowance pays for it.
    const o: Owner = { orgId: row.org_id, userId: row.user_id };
    if (!sends.allow(p.userId)) throw new HttpError(429, 'too many messages; wait a moment');
    const s = await body(c, SendSchema);
    // An admin of the item's space steers a run in words, and may stop it; the rest of it is its person's.
    if (admin && !(s.type === 'stop' || (s.type === 'send' && !s.attachments?.length && !s.points && !s.now && !s.fresh))) throw new HttpError(403, "an admin joins a person's run in words and a stop; the rest of it is theirs");
    // A pick is made before the first message and kept: the chat began on it.
    if (PICKS.has(s.type) && row.sent_at !== null) throw new HttpError(409, PICKED_AT_START);
    // A place does what it named it can do, and the person is told when it cannot.
    const need = needs(s);
    if (need !== undefined && !(await canAt(ctx.db, o, row.host)).includes(need)) throw new HttpError(409, cannot(row.host, need));
    // Its agent's question is answered while it waits; a secret is answered on its own card.
    if (s.type === 'answer') {
      const waits = (await waitingAsk(ctx.db, row.id, s.ask))?.kind;
      if (waits !== 'question' && waits !== 'plan') throw new HttpError(409, 'nothing in this conversation waits on that answer');
    }
    const runs = s.type === 'send' || s.type === 'comments' || s.type === 'resume' || s.type === 'voice';
    if (runs) await mayRun(ctx, o, row.host, row.works, row.id);
    switch (s.type) {
      case 'send': {
        if (s.attachments?.length && !(await holdsAttachments(ctx.blob, row.id, s.attachments))) throw new HttpError(409, 'a file this message names is not on the conversation; attach it again');
        // A zone the hub does not know is left out, never a reason to refuse the message.
        const id = await enqueue(ctx.db, row.id, admin ? fromAdmin(await personOf(ctx.db, p.userId), s.text) : s.text, { page: s.page, zone: s.zone && knownZone(s.zone) ? s.zone : undefined, ahead: s.now === true, fresh: s.fresh === true, attachments: s.attachments, points: s.points });
        // Sent now, it does not wait for the answer under way: that one stops, unless it is already this message's own.
        if (s.now) await chats.control(row.id, { kind: 'stop', unless: id });
        await onward(p, row);
        return c.json({ id }, 202);
      }
      case 'comments': {
        // The comments are the person's own: only they send them, into their own conversation.
        if (row.user_id !== p.userId) throw new HttpError(403, "a person's comments go only into their own conversation");
        const sent = await sendComments(ctx, o, row, (await canAt(ctx.db, o, row.host)).includes('files'), s.page, s.note);
        const id = await enqueue(ctx.db, row.id, sent.text, { zone: s.zone && knownZone(s.zone) ? s.zone : undefined, attachments: sent.attachments.length ? sent.attachments : undefined });
        ctx.log.info('sprout.comments.sent', { conversationId: row.id, batch: sent.batch.id, comments: sent.batch.comments.length, pictures: sent.attachments.length });
        await onward(p, row);
        return c.json({ id, batch: sent.batch.id }, 202);
      }
      case 'stop':
        await chats.control(row.id, { kind: 'stop' });
        return c.json({ ok: true }, 202);
      case 'answer':
        await chats.control(row.id, { kind: 'answer', ask: s.ask, answer: s.answer });
        return c.json({ ok: true }, 202);
      case 'act': {
        // The click is the person's own (ORC-0068 point 3): a token, which an agent may hold, never sends or cancels for them.
        const via = c.get('principal')?.via;
        if (via === 'token' || via === 'issuer') throw new HttpError(403, 'only the person, signed in, sends or cancels an act that waits for them');
        return c.json(await settleAct(ctx, { conversationId: row.id, ...o }, s.act, s.send));
      }
      case 'offer': {
        // The press is the person's own word to start work, as an act's is to send it.
        const via = c.get('principal')?.via;
        if (via === 'token' || via === 'issuer' || row.user_id !== p.userId) throw new HttpError(403, 'only the person, signed in, starts the work a card offers them');
        return c.json(await (s.start ? pressOffer(ctx, p, row.id, s.offer, s.start) : dropOffer(ctx, p, row.id, s.offer)));
      }
      case 'voice': {
        const { say } = await changeOn(ctx, p, { conversationId: row.id, ...o }, s.act, s.to);
        await settleAct(ctx, { conversationId: row.id, ...o }, s.act, false);
        const id = await enqueue(ctx.db, row.id, say, {});
        await onward(p, row);
        return c.json({ id }, 202);
      }
      case 'tuned.undo':
        return c.json(await undoTuned(ctx, p, row.id, s.version));
      case 'queue.edit':
        if (!(await editQueued(ctx.db, row.id, s.id, s.text))) throw new HttpError(409, 'that message is already sent');
        return c.json({ ok: true });
      case 'queue.drop':
        if (!(await dropQueued(ctx.db, row.id, s.id))) throw new HttpError(409, 'that message is already sent');
        return c.json({ ok: true });
      case 'queue.now':
        if (!(await aheadQueued(ctx.db, row.id, s.id))) throw new HttpError(409, 'that message is already sent');
        await chats.control(row.id, { kind: 'stop', unless: s.id });
        wake(row.id);
        return c.json({ ok: true }, 202);
      case 'resume': {
        const id = await resumeTurn(ctx.db, row.id, s.turn);
        if (id === undefined) throw new HttpError(409, 'there is nothing to resume now: the turn went on or was put away, or Sprout is at work here');
        await onward(p, row);
        return c.json({ id }, 202);
      }
      case 'resume.later':
        await resumeLater(ctx.db, row.id, s.turn, s.on);
        return c.json({ ok: true });
      case 'resume.drop':
        await dropCut(ctx.db, row.id, s.turn);
        return c.json({ ok: true });
      case 'rate':
        await rate(ctx.db, row, s.turn, s.rating);
        return c.json({ ok: true });
      case 'rewind':
        await rewindTo(ctx.db, row.id, s.message);
        return c.json({ ok: true });
      case 'model':
        if ((await pickModel(ctx, c.get('principal')!)).locked) throw new HttpError(409, 'an admin holds your conversations to one model');
        await append(ctx.db, row.id, [{ kind: 'model', model: s.model }]);
        return c.json({ ok: true });
      case 'persona': {
        if (!(await openPersonas(ctx, c.get('principal')!)).names.includes(s.persona)) throw new HttpError(400, `${s.persona} is not a persona open to you`);
        if (row.persona !== s.persona) {
          await append(ctx.db, row.id, [{ kind: 'persona', persona: s.persona }]);
        }
        return c.json({ ok: true });
      }
      case 'effort':
        await append(ctx.db, row.id, [{ kind: 'effort', effort: s.effort }]);
        return c.json({ ok: true });
    }
  });

  app.get(`${SPROUT_API}/:id/events`, async (c) => {
    const { row } = await joinedConversation(ctx, person(c), c.req.param('id'));
    let held = placeOf(c.req.header('last-event-id') ?? c.req.query('after'));
    return eventStream(c, ctx, async (write, end) => {
      const catchUp = follower(ctx, 'sprout chat', async () => {
        const events: ConversationEvent[] = await eventsAfter(ctx.db, row.id, held, PAGE);
        for (const e of events) write(`id: ${e.seq}\nevent: ${STREAM_EVENT}\ndata: ${JSON.stringify(e)}\n\n`);
        held = events.at(-1)?.seq ?? held;
        return events.length === PAGE;
      });
      // Listen first, then read: an event written between the two is read either way, and never twice.
      const unsubscribe = await conversations.subscribe(row.id, () => void catchUp().catch(end), end);
      await catchUp();
      return unsubscribe;
    });
  });

  // A person's list: says `conversations` when one of theirs starts, changes state or title, or is deleted.
  app.get('/api/sprout/events', async (c) => {
    const o = owner(c);
    return eventStream(c, ctx, async (write, end) => lists.subscribe(o.userId, () => write('event: conversations\ndata: {}\n\n'), end));
  });

  app.get('/api/sprout/retention', async (c) => {
    const p = c.get('principal');
    if (!(p !== undefined && overrides(p))) throw new HttpError(403, 'only an admin sets how long conversations are kept');
    return c.json({ days: await retentionDays(ctx, p.orgId), default: DEFAULT_RETENTION_DAYS });
  });

  app.put('/api/sprout/retention', async (c) => {
    const p = c.get('principal');
    if (!(p !== undefined && overrides(p)) || p.viewAs) throw new HttpError(403, 'only an admin sets how long conversations are kept');
    const input = await body(c, RetentionSchema);
    const before = await retentionDays(ctx, p.orgId);
    await setOrgSetting(ctx.db, p.orgId, RETENTION_KEY, input.days);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'sprout.retention.set', surface: p.surface, target: `org:${p.orgId}`, details: { before, after: input.days } });
    return c.json({ days: input.days });
  });

  return app;
}

function placeOf(v: string | undefined): number {
  const n = Number(v ?? 0);
  return Number.isInteger(n) && n > 0 ? n : 0;
}
